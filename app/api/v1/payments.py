import os
import json
import logging
from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from dodopayments import AsyncDodoPayments
from standardwebhooks import Webhook

from app.core.config import settings
from app.core.database import get_db
from app.api.deps import get_current_user, get_current_user_allow_suspended

from datetime import datetime, timezone
from app.models.user import User

from app.api.v1.users import trim_downgraded_user_favorites, downgrade_user_to_free

logger = logging.getLogger(__name__)
router = APIRouter()

DODO_PRODUCT_IDS = {
    ("streaming", "monthly"): os.environ.get("DODO_PRODUCT_STREAMING", "pdt_0NqE4c0UAsxsdIbYnD6sp"),
    ("reading", "monthly"): os.environ.get("DODO_PRODUCT_READING", "pdt_0NqE4q3p8OhLRrxSfs4Wf"),
    ("premium", "monthly"): os.environ.get("DODO_PRODUCT_PREMIUM_MONTHLY", "pdt_0NsJVLl0Ryscu40GvFXXa"),
    ("premium", "annual"): os.environ.get("DODO_PRODUCT_PREMIUM_ANNUAL", "pdt_0NqE5BtFYSASvu9BDo3W9"),
}

def resolve_plan_from_product_id(product_id: str | None) -> tuple[str, str]:
    if not product_id:
        return ("premium", "monthly")
    for (tier, cycle), pid in DODO_PRODUCT_IDS.items():
        if pid == product_id:
            return (tier, cycle)
    return ("premium", "monthly")

class CreateCheckoutRequest(BaseModel):
    plan: str = "premium"  # 'streaming', 'reading', 'premium'
    billing_cycle: str = "monthly"  # 'monthly', 'annual'
    discount_code: str | None = None

def get_dodo_client() -> AsyncDodoPayments:
    api_key = settings.DODO_PAYMENTS_API_KEY or os.environ.get("DODO_PAYMENTS_API_KEY", "")
    env = settings.DODO_PAYMENTS_ENVIRONMENT or os.environ.get("DODO_PAYMENTS_ENVIRONMENT", "test_mode")
    return AsyncDodoPayments(
        bearer_token=api_key,
        environment=env
    )

def _plan_rank(plan_tier: str | None, billing_cycle: str | None = "monthly") -> int:
    tier = (plan_tier or "free").lower().strip()
    cycle = (billing_cycle or "monthly").lower().strip()
    if tier == "premium":
        return 3 if cycle == "annual" else 2
    if tier in ("streaming", "reading"):
        return 1
    return 0


def _is_plan_downgrade(
    current_tier: str | None,
    current_cycle: str | None,
    target_tier: str,
    target_cycle: str,
) -> bool:
    return _plan_rank(target_tier, target_cycle) < _plan_rank(current_tier, current_cycle)


@router.post("/create-checkout")
async def create_checkout_session(
    request: Request,
    payload: CreateCheckoutRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Creates a Dodo Payments checkout session for the current user,
    or changes the plan on an existing active subscription.
    """
    api_key = settings.DODO_PAYMENTS_API_KEY
    plan = "premium"
    billing_cycle = (payload.billing_cycle if payload else "monthly").lower().strip()
    if billing_cycle not in ("monthly", "annual"):
        billing_cycle = "monthly"

    product_id = DODO_PRODUCT_IDS.get((plan, billing_cycle)) or settings.DODO_PAYMENTS_PRODUCT_ID

    if not api_key or not product_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Payments service is not configured"
        )

    client = get_dodo_client()

    # If user already has an active subscription (even if scheduled to cancel at period end),
    # change plan on the existing subscription instead of creating a duplicate checkout.
    if current_user.dodo_subscription_id and current_user.is_pro:
        try:
            if current_user.is_pro_cancelled:
                await client.subscriptions.update(
                    current_user.dodo_subscription_id,
                    cancel_at_next_billing_date=False,
                )
                current_user.is_pro_cancelled = False

            is_downgrade = _is_plan_downgrade(
                current_user.plan_tier,
                current_user.billing_cycle,
                plan,
                billing_cycle,
            )
            effective_at = "next_billing_date" if is_downgrade else "immediately"
            proration_mode = "do_not_bill" if is_downgrade else "prorated_immediately"
            discount_code = (payload.discount_code or "").strip() if payload and payload.discount_code else None

            change_kwargs: dict = {
                "subscription_id": current_user.dodo_subscription_id,
                "product_id": product_id,
                "proration_billing_mode": proration_mode,
                "quantity": 1,
                "effective_at": effective_at,
                "on_payment_failure": "prevent_change",
                "cancel_scheduled_change_plan": True,
                "metadata": {
                    "user_id": str(current_user.id),
                    "username": current_user.username,
                    "plan_tier": plan,
                    "billing_cycle": billing_cycle,
                },
            }
            if discount_code:
                change_kwargs["discount_codes"] = [discount_code]

            resp = await client.subscriptions.change_plan(**change_kwargs)

            payment_link = getattr(resp, "payment_link", None)
            if payment_link:
                db.commit()
                return {
                    "checkout_url": payment_link,
                    "payment_id": getattr(resp, "payment_id", None),
                }

            if is_downgrade:
                # Scheduled for next billing date: user keeps their current plan until period end
                db.commit()
                db.refresh(current_user)
                return {
                    "changed_plan": True,
                    "scheduled": True,
                    "effective_at": "next_billing_date",
                    "plan_tier": current_user.plan_tier,
                    "billing_cycle": current_user.billing_cycle,
                    "scheduled_plan_tier": plan,
                    "scheduled_billing_cycle": billing_cycle,
                    "next_billing_date": current_user.pro_expires_at.isoformat() if current_user.pro_expires_at else None,
                }

            current_user.plan_tier = plan
            current_user.billing_cycle = billing_cycle
            # Preserve saved customizations (profile_color, category_order, banner, background)
            # in DB so they restore automatically if the user upgrades again later;
            # output endpoints mask unearned customizations by active plan_tier.
            db.commit()
            db.refresh(current_user)
            return {
                "changed_plan": True,
                "scheduled": False,
                "effective_at": "immediately",
                "plan_tier": plan,
                "billing_cycle": billing_cycle
            }
        except Exception as e:
            logger.error(f"Error changing Dodo subscription plan: {e}", exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not change subscription plan: {str(e)}"
            )

    # Determine return URL based on request origin or default to settings
    origin = request.headers.get("origin") or "https://pathd.net"
    return_url = f"{origin}/profile?payment=success"

    # Calculate trial period days if user has remaining gifted pro time
    subscription_data = {}
    if current_user.pro_expires_at and not current_user.dodo_subscription_id:
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        exp = current_user.pro_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp > now:
            import math
            remaining_seconds = (exp - now).total_seconds()
            trial_days = max(1, math.ceil(remaining_seconds / 86400))
            subscription_data["trial_period_days"] = trial_days

    # Prevent repeat free trial abuse for accounts that already had a Dodo subscription/customer
    if "trial_period_days" not in subscription_data and current_user.dodo_customer_id:
        subscription_data["trial_period_days"] = 0

    checkout_payload: dict = {
        "product_cart": [{
            "product_id": product_id,
            "quantity": 1
        }],
        "customer": {
            "email": current_user.email
        },
        "metadata": {
            "user_id": str(current_user.id),
            "username": current_user.username,
            "plan_tier": plan,
            "billing_cycle": billing_cycle
        },
        "return_url": return_url
    }

    if subscription_data:
        checkout_payload["subscription_data"] = subscription_data

    try:
        session = await client.checkout_sessions.create(**checkout_payload)
        return {
            "checkout_url": session.checkout_url,
            "session_id": session.session_id
        }
    except Exception as e:
        logger.error(f"Error creating Dodo checkout session: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not create checkout session: {str(e)}"
        )


class VerifyPaymentRequest(BaseModel):
    subscription_id: str | None = None
    status: str | None = None

@router.post("/verify-success")
async def verify_payment_success(
    payload: VerifyPaymentRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Verifies subscription status directly with Dodo Payments API before activating Pro
    """
    sub_id = payload.subscription_id or current_user.dodo_subscription_id
    if not sub_id or not settings.DODO_PAYMENTS_API_KEY:
        # Fallback to existing state if no API key or no sub_id
        return {"status": "pending", "is_pro": current_user.is_pro, "is_pro_cancelled": current_user.is_pro_cancelled}

    client = get_dodo_client()
    try:
        sub = await client.subscriptions.retrieve(subscription_id=sub_id)
        # Check that the subscription belongs to this user's email or metadata
        sub_email = getattr(getattr(sub, 'customer', None), 'email', None)
        sub_metadata = getattr(sub, 'metadata', {}) or {}
        user_id_meta = str(sub_metadata.get('user_id', ''))
        
        matches_user = (user_id_meta == str(current_user.id)) or (sub_email and sub_email.lower() == current_user.email.lower())
        sub_status = getattr(sub, 'status', '').lower()
        
        if matches_user and sub_status in ['active', 'succeeded', 'trialing', 'on_trial']:
            tier, cycle = resolve_plan_from_product_id(getattr(sub, 'product_id', None))
            current_user.is_pro = True
            current_user.is_pro_cancelled = bool(getattr(sub, 'cancel_at_next_billing_date', False))
            current_user.plan_tier = tier
            current_user.billing_cycle = cycle
            current_user.dodo_subscription_id = sub_id
            sub_customer_id = getattr(getattr(sub, 'customer', None), 'customer_id', None)
            if sub_customer_id:
                current_user.dodo_customer_id = str(sub_customer_id)
            next_billing = getattr(sub, 'next_billing_date', None) or getattr(sub, 'expires_at', None)
            if next_billing:
                try:
                    if isinstance(next_billing, str):
                        current_user.pro_expires_at = datetime.fromisoformat(next_billing.replace("Z", "+00:00"))
                    elif isinstance(next_billing, datetime):
                        current_user.pro_expires_at = next_billing
                except Exception:
                    pass
            db.commit()
            db.refresh(current_user)
            logger.info(f"User {current_user.username} verified and activated Pro via Dodo API (sub={sub_id})")
            return {
                "status": "success",
                "is_pro": True,
                "is_pro_cancelled": current_user.is_pro_cancelled,
                "plan_tier": current_user.plan_tier,
                "billing_cycle": current_user.billing_cycle,
                "pro_expires_at": current_user.pro_expires_at
            }
        else:
            logger.warning(f"Subscription check failed for user {current_user.username}: status={sub_status}, matches={matches_user}")
    except Exception as e:
        logger.error(f"Error validating Dodo subscription {sub_id} with API: {e}")

    return {"status": "pending", "is_pro": current_user.is_pro, "is_pro_cancelled": current_user.is_pro_cancelled, "pro_expires_at": current_user.pro_expires_at}


VALID_CANCELLATION_FEEDBACK = {
    "too_expensive",
    "missing_features",
    "switched_service",
    "unused",
    "customer_service",
    "low_quality",
    "too_complex",
    "other",
}


class CancelSubscriptionRequest(BaseModel):
    cancellation_feedback: str | None = None
    cancellation_comment: str | None = None


async def cancel_dodo_subscription_direct(
    subscription_id: str,
    cancellation_feedback: str | None = None,
    cancellation_comment: str | None = None,
) -> dict | None:
    """
    Directly requests Dodo Payments to cancel a subscription at next billing date (stops renewals)
    """
    if not subscription_id or not settings.DODO_PAYMENTS_API_KEY:
        return None
    client = get_dodo_client()
    try:
        update_kwargs: dict = {
            "subscription_id": subscription_id,
            "cancel_at_next_billing_date": True,
            "cancel_reason": "cancelled_by_customer",
        }
        if cancellation_feedback and cancellation_feedback in VALID_CANCELLATION_FEEDBACK:
            update_kwargs["cancellation_feedback"] = cancellation_feedback
        if cancellation_comment and cancellation_comment.strip():
            update_kwargs["cancellation_comment"] = cancellation_comment.strip()[:500]
        sub = await client.subscriptions.update(**update_kwargs)
        logger.info(f"Dodo subscription {subscription_id} scheduled for cancellation at next billing date.")
        next_billing = getattr(sub, 'next_billing_date', None) or getattr(sub, 'expires_at', None)
        return {
            "subscription_id": subscription_id,
            "next_billing_date": next_billing,
            "status": getattr(sub, 'status', None)
        }
    except Exception as e:
        logger.error(f"Error cancelling Dodo subscription {subscription_id}: {e}")
        return None


@router.post("/cancel-subscription")
async def cancel_my_subscription(
    payload: CancelSubscriptionRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user_allow_suspended),
    db: Session = Depends(get_db)
):
    """
    Cancels auto-renewal of Premium subscription. Access remains active until the end of the paid period.
    """
    sub_id = current_user.dodo_subscription_id
    if sub_id:
        sub_info = await cancel_dodo_subscription_direct(
            sub_id,
            cancellation_feedback=payload.cancellation_feedback if payload else None,
            cancellation_comment=payload.cancellation_comment if payload else None,
        )
        current_user.is_pro_cancelled = True
        if sub_info and sub_info.get("next_billing_date"):
            nb = sub_info["next_billing_date"]
            try:
                if isinstance(nb, str):
                    current_user.pro_expires_at = datetime.fromisoformat(nb.replace("Z", "+00:00"))
                elif isinstance(nb, datetime):
                    current_user.pro_expires_at = nb
            except Exception:
                pass
        db.commit()
        db.refresh(current_user)
        return {
            "message": "Your subscription has been cancelled. You will retain all your subscription benefits until the end of your paid billing period, and you will not be charged again.",
            "status": "cancelled_at_period_end",
            "is_pro_cancelled": True,
            "pro_expires_at": current_user.pro_expires_at
        }
    else:
        # If user had a manual grant or mock pro
        downgrade_user_to_free(current_user, db)
        db.commit()
        return {
            "message": "Subscription cancelled successfully.",
            "status": "cancelled",
            "is_pro_cancelled": False,
            "pro_expires_at": None
        }


@router.post("/update-payment-method")
async def update_payment_method(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Generates a Dodo Payments link to update the payment method for an active subscription."""
    if not current_user.dodo_subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active Dodo Payments subscription found."
        )

    origin = request.headers.get("origin") or "https://pathd.net"
    return_url = f"{origin}/profile"

    try:
        client = get_dodo_client()
        resp = await client.subscriptions.update_payment_method(
            subscription_id=current_user.dodo_subscription_id,
            payment_method={"type": "new", "return_url": return_url}
        )
        return {"payment_link": getattr(resp, "payment_link", None)}
    except Exception as e:
        logger.error(f"Error generating payment method update link: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not generate payment method update link: {str(e)}"
        )


@router.post("/reactivate-subscription")
async def reactivate_my_subscription(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Restores auto-renewal on a subscription scheduled to cancel at next billing date."""
    if not current_user.dodo_subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active Dodo Payments subscription found."
        )
    try:
        client = get_dodo_client()
        sub = await client.subscriptions.update(
            subscription_id=current_user.dodo_subscription_id,
            cancel_at_next_billing_date=False,
        )
        current_user.is_pro_cancelled = False
        next_billing = getattr(sub, "next_billing_date", None) or getattr(sub, "expires_at", None)
        if next_billing:
            try:
                if isinstance(next_billing, str):
                    current_user.pro_expires_at = datetime.fromisoformat(next_billing.replace("Z", "+00:00"))
                elif isinstance(next_billing, datetime):
                    current_user.pro_expires_at = next_billing
            except Exception:
                pass
        db.commit()
        db.refresh(current_user)
        return {
            "status": "reactivated",
            "is_pro_cancelled": False,
            "pro_expires_at": current_user.pro_expires_at,
        }
    except Exception as e:
        logger.error(f"Error reactivating Dodo subscription: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not reactivate subscription: {str(e)}"
        )


@router.post("/customer-portal")
async def create_customer_portal_session(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Creates a Dodo Payments Customer Portal session (invoices, payment history, billing management)."""
    if not settings.DODO_PAYMENTS_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Payments service is not configured"
        )
    client = get_dodo_client()
    customer_id = current_user.dodo_customer_id

    # Auto-resolve customer_id from active subscription if it wasn't saved yet
    if not customer_id and current_user.dodo_subscription_id:
        try:
            sub = await client.subscriptions.retrieve(subscription_id=current_user.dodo_subscription_id)
            sub_cust = getattr(getattr(sub, "customer", None), "customer_id", None)
            if sub_cust:
                customer_id = str(sub_cust)
                current_user.dodo_customer_id = customer_id
                db.commit()
        except Exception as e:
            logger.warning(f"Could not resolve customer_id from subscription: {e}")

    if not customer_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No billing customer profile found for this account."
        )

    origin = request.headers.get("origin") or "https://pathd.net"
    return_url = f"{origin}/settings"
    try:
        portal = await client.customers.customer_portal.create(
            customer_id=customer_id,
            return_url=return_url,
        )
        return {"link": getattr(portal, "link", None)}
    except Exception as e:
        logger.error(f"Error creating Dodo customer portal session: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not open billing portal: {str(e)}"
        )


@router.get("/subscription-status")
async def get_subscription_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Returns live subscription details from Dodo Payments (next charge, scheduled change, status)."""
    if not current_user.dodo_subscription_id or not settings.DODO_PAYMENTS_API_KEY:
        return {
            "has_subscription": False,
            "status": None,
            "scheduled_change": None,
        }

    try:
        client = get_dodo_client()
        sub = await client.subscriptions.retrieve(subscription_id=current_user.dodo_subscription_id)
        live_status = str(getattr(sub, "status", "") or "").lower()
        if live_status in ("cancelled", "expired", "failed"):
            from app.api.v1.users import downgrade_user_to_free
            downgrade_user_to_free(current_user, db)
            db.commit()
            return {
                "has_subscription": False,
                "status": live_status,
                "scheduled_change": None,
            }
        sub_customer_id = getattr(getattr(sub, "customer", None), "customer_id", None)
        if sub_customer_id and not current_user.dodo_customer_id:
            current_user.dodo_customer_id = str(sub_customer_id)
            db.commit()

        raw_scheduled = getattr(sub, "scheduled_change", None)
        scheduled_info = None
        if raw_scheduled:
            sched_product_id = (
                raw_scheduled.get("product_id")
                if isinstance(raw_scheduled, dict)
                else getattr(raw_scheduled, "product_id", None)
            )
            sched_effective_at = (
                raw_scheduled.get("effective_at")
                if isinstance(raw_scheduled, dict)
                else getattr(raw_scheduled, "effective_at", None)
            )
            if sched_product_id:
                sched_tier, sched_cycle = resolve_plan_from_product_id(sched_product_id)
                scheduled_info = {
                    "plan_tier": sched_tier,
                    "billing_cycle": sched_cycle,
                    "effective_at": sched_effective_at.isoformat() if isinstance(sched_effective_at, datetime) else sched_effective_at,
                }

        next_billing = getattr(sub, "next_billing_date", None)
        return {
            "has_subscription": True,
            "status": getattr(sub, "status", None),
            "cancel_at_next_billing_date": bool(getattr(sub, "cancel_at_next_billing_date", False)),
            "next_billing_date": next_billing.isoformat() if isinstance(next_billing, datetime) else next_billing,
            "recurring_pre_tax_amount": getattr(sub, "recurring_pre_tax_amount", None),
            "currency": getattr(sub, "currency", "USD"),
            "has_payment_method": getattr(sub, "has_payment_method", True),
            "scheduled_change": scheduled_info,
        }
    except Exception as e:
        logger.warning(f"Could not fetch live Dodo subscription status: {e}")
        return {
            "has_subscription": bool(current_user.dodo_subscription_id),
            "status": None,
            "cancel_at_next_billing_date": bool(current_user.is_pro_cancelled),
            "next_billing_date": current_user.pro_expires_at.isoformat() if current_user.pro_expires_at else None,
            "scheduled_change": None,
        }


@router.post("/preview-change-plan")
async def preview_change_plan(
    payload: CreateCheckoutRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user),
):
    """Previews the exact prorated immediate charge for changing a subscription plan."""
    if not current_user.dodo_subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active Dodo Payments subscription found."
        )

    plan = "premium"
    billing_cycle = (payload.billing_cycle if payload else "monthly").lower().strip()
    if billing_cycle not in ("monthly", "annual"):
        billing_cycle = "monthly"

    product_id = DODO_PRODUCT_IDS.get((plan, billing_cycle)) or settings.DODO_PAYMENTS_PRODUCT_ID
    if not product_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Payments service is not configured"
        )

    try:
        client = get_dodo_client()
        is_downgrade = _is_plan_downgrade(
            current_user.plan_tier,
            current_user.billing_cycle,
            plan,
            billing_cycle,
        )
        effective_at = "next_billing_date" if is_downgrade else "immediately"
        proration_mode = "do_not_bill" if is_downgrade else "prorated_immediately"
        discount_code = (payload.discount_code or "").strip() if payload and payload.discount_code else None
        preview_kwargs: dict = {
            "subscription_id": current_user.dodo_subscription_id,
            "product_id": product_id,
            "proration_billing_mode": proration_mode,
            "quantity": 1,
            "effective_at": effective_at,
            "on_payment_failure": "prevent_change",
            "cancel_scheduled_change_plan": True,
        }
        if discount_code:
            preview_kwargs["discount_codes"] = [discount_code]
        resp = await client.subscriptions.preview_change_plan(**preview_kwargs)
        immediate_charge = getattr(resp, "immediate_charge", None)
        summary = getattr(immediate_charge, "summary", None) if immediate_charge else None
        total_amount = getattr(summary, "total_amount", None) if summary else None
        currency = getattr(summary, "currency", "USD") if summary else "USD"
        return {
            "total_amount": 0 if is_downgrade and total_amount is None else total_amount,
            "currency": currency,
            "effective_at": effective_at,
            "is_downgrade": is_downgrade,
        }
    except Exception as e:
        logger.error(f"Error previewing plan change: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not preview plan change: {str(e)}"
        )


@router.delete("/cancel-scheduled-plan-change")
async def cancel_scheduled_plan_change(
    current_user: User = Depends(get_current_user),
):
    """Cancels a pending scheduled plan change on the user's active Dodo subscription."""
    if not current_user.dodo_subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active Dodo Payments subscription found."
        )
    try:
        client = get_dodo_client()
        await client.subscriptions.cancel_change_plan(current_user.dodo_subscription_id)
        return {"status": "cancelled"}
    except Exception as e:
        logger.error(f"Error cancelling scheduled plan change: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not cancel scheduled plan change: {str(e)}"
        )


_PROCESSED_WEBHOOK_IDS: dict[str, float] = {}
_PROCESSED_WEBHOOK_MAX = 2000


@router.post("/webhook")
async def dodo_webhook(
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Handles incoming webhook notifications from Dodo Payments
    """
    raw_body = await request.body()
    body_str = raw_body.decode("utf-8")
    
    headers = request.headers
    webhook_id = (headers.get("webhook-id") or "").strip()
    webhook_secret = settings.DODO_PAYMENTS_WEBHOOK_KEY

    if webhook_secret:
        webhook_headers = {
            "webhook-id": webhook_id,
            "webhook-signature": headers.get("webhook-signature", ""),
            "webhook-timestamp": headers.get("webhook-timestamp", "")
        }
        try:
            wh = Webhook(webhook_secret)
            wh.verify(body_str, webhook_headers)
        except WebhookVerificationError as e:
            logger.error(f"Dodo webhook signature verification failed: {e}")
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature")
    else:
        if settings.ENVIRONMENT == "production":
            logger.error("Dodo Payments webhook secret not configured in production! Rejecting webhook.")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Webhook secret not configured"
            )
        logger.warning("Dodo Payments webhook secret not configured. Skipping verification (dev mode only).")

    # Idempotency: ignore duplicate webhook retries with the same webhook-id
    if webhook_id:
        if webhook_id in _PROCESSED_WEBHOOK_IDS:
            logger.info(f"Ignoring duplicate Dodo webhook-id={webhook_id}")
            return {"status": "ignored", "reason": "Duplicate webhook-id"}
        if len(_PROCESSED_WEBHOOK_IDS) >= _PROCESSED_WEBHOOK_MAX:
            oldest_key = next(iter(_PROCESSED_WEBHOOK_IDS))
            _PROCESSED_WEBHOOK_IDS.pop(oldest_key, None)
        _PROCESSED_WEBHOOK_IDS[webhook_id] = datetime.now(timezone.utc).timestamp()

    try:
        payload = json.loads(body_str)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON payload")

    event_type = payload.get("type", "")
    data = payload.get("data", {})
    
    logger.info(f"Received Dodo Payments webhook event: {event_type}")

    # Extract user identifiers from metadata, customer info, or subscription/customer IDs
    metadata = data.get("metadata", {}) or {}
    user_id = metadata.get("user_id")
    customer = data.get("customer", {}) or {}
    customer_email = customer.get("email")
    subscription_id = data.get("subscription_id") or data.get("id")
    customer_id = data.get("customer_id") or customer.get("customer_id")

    user = None
    if user_id:
        try:
            user = db.query(User).filter(User.id == int(user_id)).first()
        except (ValueError, TypeError):
            pass

    # Reliable fallback: match by stored dodo_subscription_id
    if not user and subscription_id:
        user = db.query(User).filter(User.dodo_subscription_id == str(subscription_id)).first()

    # Reliable fallback: match by stored dodo_customer_id
    if not user and customer_id:
        user = db.query(User).filter(User.dodo_customer_id == str(customer_id)).first()

    # Fallback: match by email case-insensitively
    if not user and customer_email:
        user = db.query(User).filter(User.email.ilike(customer_email.strip())).first()

    if not user:
        logger.warning(f"Webhook received for unknown user (user_id={user_id}, subscription_id={subscription_id}, customer_id={customer_id}, email={customer_email})")
        return {"status": "ignored", "reason": "User not found"}

    if subscription_id and not user.dodo_subscription_id:
        user.dodo_subscription_id = str(subscription_id)
    if customer_id and not user.dodo_customer_id:
        user.dodo_customer_id = str(customer_id)

    # Events that grant or maintain Pro / Premium
    pro_active_events = [
        "payment.succeeded",
        "subscription.active",
        "subscription.renewed",
        "subscription.unpaused",
        "subscription.plan_changed",
        "entitlement_grant.created"
    ]

    # Events that revoke Pro / Premium
    pro_revoked_events = [
        "subscription.cancelled",
        "subscription.expired",
        "subscription.failed",
        "subscription.paused",
        "subscription.on_hold",
        "entitlement_grant.revoked",
        "refund.succeeded",
        "dispute.lost",
        "dispute.accepted",
        "payment.cancelled"
    ]

    from app.models.admin_log import record_webhook_event

    if event_type in pro_active_events:
        # Ignore stale payment.succeeded for a different/old subscription
        if (
            event_type == "payment.succeeded"
            and subscription_id
            and user.dodo_subscription_id
            and str(subscription_id) != str(user.dodo_subscription_id)
        ):
            record_webhook_event(
                db, event_type=event_type, status="ignored",
                user_id=user.id, username=user.username,
                subscription_id=str(subscription_id),
                plan_tier=user.plan_tier,
                detail="Ignored payment.succeeded for non-current subscription_id"
            )
            return {"status": "ignored", "reason": "Different subscription_id"}

        user.is_pro = True
        cancel_flag = data.get("cancel_at_next_billing_date")
        if cancel_flag is True:
            user.is_pro_cancelled = True
        elif cancel_flag is False or event_type != "payment.succeeded":
            user.is_pro_cancelled = False
        product_id_hook = data.get("product_id") or ((data.get("product_cart") or [{}])[0].get("product_id") if isinstance(data.get("product_cart"), list) and len(data.get("product_cart")) > 0 else None)
        if product_id_hook:
            tier, cycle = resolve_plan_from_product_id(product_id_hook)
            user.plan_tier = tier
            user.billing_cycle = cycle
        elif metadata.get("plan_tier") in ("streaming", "reading", "premium"):
            user.plan_tier = metadata.get("plan_tier")
            user.billing_cycle = metadata.get("billing_cycle") or "monthly"
        if subscription_id:
            if (
                event_type == "subscription.active"
                and user.dodo_subscription_id
                and str(subscription_id) != str(user.dodo_subscription_id)
            ):
                old_sub_id = str(user.dodo_subscription_id)
                try:
                    await cancel_dodo_subscription_direct(old_sub_id)
                    logger.info(f"Auto-cancelled duplicate/old Dodo subscription {old_sub_id} for user {user.username}")
                except Exception as exc:
                    logger.warning(f"Failed to auto-cancel old Dodo subscription {old_sub_id} for user {user.username}: {exc}")
            user.dodo_subscription_id = str(subscription_id)
        if customer_id:
            user.dodo_customer_id = str(customer_id)
        next_billing = data.get("next_billing_date")
        if next_billing:
            try:
                if isinstance(next_billing, str):
                    user.pro_expires_at = datetime.fromisoformat(next_billing.replace("Z", "+00:00"))
                elif isinstance(next_billing, datetime):
                    user.pro_expires_at = next_billing
            except Exception:
                pass
        db.commit()
        record_webhook_event(
            db, event_type=event_type, status="ok",
            user_id=user.id, username=user.username,
            subscription_id=str(subscription_id) if subscription_id else None,
            plan_tier=user.plan_tier,
            detail="Subscription activated/renewed"
        )
        logger.info(f"User {user.username} (ID: {user.id}) upgraded/maintained Pro via webhook event: {event_type}")

    elif event_type in pro_revoked_events:
        # Ignore revocation if the user no longer holds this subscription (e.g. switched plans or was granted gifted time)
        if subscription_id and (not user.dodo_subscription_id or str(subscription_id) != str(user.dodo_subscription_id)):
            logger.info(
                f"Ignoring {event_type} for old/detached subscription {subscription_id} "
                f"(user {user.username} current subscription: {user.dodo_subscription_id})"
            )
            record_webhook_event(
                db, event_type=event_type, status="ignored",
                user_id=user.id, username=user.username,
                subscription_id=str(subscription_id),
                plan_tier=user.plan_tier,
                detail="Ignored stale/detached subscription_id"
            )
            return {"status": "ignored", "reason": "Different or detached subscription_id"}
        downgrade_user_to_free(user, db)
        db.commit()
        record_webhook_event(
            db, event_type=event_type, status="ok",
            user_id=user.id, username=user.username,
            subscription_id=str(subscription_id) if subscription_id else None,
            plan_tier="free",
            detail="Downgraded to Free (Option B)"
        )
        logger.info(f"User {user.username} (ID: {user.id}) downgraded from Pro via webhook event: {event_type}")

    elif event_type in ["payment.failed", "subscription.past_due"]:
        # Keep access during grace period, record the failure, and alert the user to update their payment method
        try:
            from app.models.notification import Notification
            db.add(Notification(
                user_id=user.id,
                actor_id=None,
                type="system",
                message="No pudimos procesar el cobro de tu suscripción. Actualiza tu método de pago en Configuración para no perder tus beneficios.",
                link="/settings",
                is_read=False,
            ))
            db.commit()
        except Exception as notif_err:
            logger.warning(f"Could not create payment failure notification: {notif_err}")
        record_webhook_event(
            db, event_type=event_type, status="warning",
            user_id=user.id, username=user.username,
            subscription_id=str(subscription_id) if subscription_id else None,
            plan_tier=user.plan_tier,
            detail="Payment failed / subscription past due — user notified to update payment method"
        )
        logger.warning(f"User {user.username} (ID: {user.id}) received {event_type} for sub={subscription_id}")

    elif event_type in ["subscription.updated"]:
        changed_details = []
        product_id_hook = data.get("product_id") or (
            (data.get("product_cart") or [{}])[0].get("product_id")
            if isinstance(data.get("product_cart"), list) and len(data.get("product_cart")) > 0
            else None
        )
        if product_id_hook:
            tier, cycle = resolve_plan_from_product_id(product_id_hook)
            if tier != user.plan_tier or cycle != user.billing_cycle:
                user.plan_tier = tier
                user.billing_cycle = cycle
                changed_details.append(f"Plan updated to {tier} ({cycle})")

        next_billing = data.get("next_billing_date") or data.get("expires_at")
        if next_billing:
            try:
                if isinstance(next_billing, str):
                    user.pro_expires_at = datetime.fromisoformat(next_billing.replace("Z", "+00:00"))
                elif isinstance(next_billing, datetime):
                    user.pro_expires_at = next_billing
            except Exception:
                pass

        cancel_at_period_end = data.get("cancel_at_next_billing_date")
        if cancel_at_period_end is True:
            user.is_pro_cancelled = True
            changed_details.append(f"Scheduled cancellation at {user.pro_expires_at}")
            logger.info(f"User {user.username} marked as pro_cancelled (expires at {user.pro_expires_at}).")
        elif cancel_at_period_end is False:
            user.is_pro_cancelled = False
            changed_details.append("Auto-renewal restored")
            logger.info(f"User {user.username} renewed auto-renewal (is_pro_cancelled=False).")

        db.commit()
        record_webhook_event(
            db, event_type=event_type, status="ok",
            user_id=user.id, username=user.username,
            subscription_id=str(subscription_id) if subscription_id else None,
            plan_tier=user.plan_tier,
            detail="; ".join(changed_details) if changed_details else "Subscription updated"
        )
    else:
        record_webhook_event(
            db, event_type=event_type or "unknown", status="ignored",
            user_id=user.id, username=user.username,
            subscription_id=str(subscription_id) if subscription_id else None,
            plan_tier=user.plan_tier,
            detail="Unhandled event type"
        )

    return {"status": "success", "event": event_type}
