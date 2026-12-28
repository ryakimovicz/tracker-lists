import json
import urllib.request
import urllib.error
from typing import Optional, Any
from app.core.config import settings

class EmailService:
    @classmethod
    def send_email(cls, to_email: str, subject: str, html_content: str) -> bool:
        """
        Sends an email using the Resend REST API.
        Falls back gracefully and logs if API key is missing or request fails.
        """
        api_key = getattr(settings, "RESEND_API_KEY", None)
        if not api_key:
            print(f"[EmailService] RESEND_API_KEY not configured. Email to {to_email} not sent.")
            return False

        from_email = getattr(settings, "EMAILS_FROM_EMAIL", "Pathd <noreply@pathd.net>")
        
        payload = {
            "from": from_email,
            "to": [to_email],
            "subject": subject,
            "html": html_content
        }

        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "User-Agent": settings.USER_AGENT
            },
            method="POST"
        )

        try:
            with urllib.request.urlopen(req, timeout=10) as response:
                if response.status in (200, 201):
                    res_body = json.loads(response.read().decode())
                    print(f"[EmailService] Email successfully sent to {to_email}. ID: {res_body.get('id')}")
                    return True
                else:
                    print(f"[EmailService] Resend API returned status {response.status}")
                    return False
        except urllib.error.HTTPError as e:
            err_msg = e.read().decode() if e.fp else str(e)
            print(f"[EmailService] HTTPError sending email to {to_email}: {e.code} - {err_msg}")
            return False
        except Exception as e:
            print(f"[EmailService] Exception sending email to {to_email}: {str(e)}")
            return False

    @classmethod
    def send_verification_email(cls, to_email: str, username: str, token: str, lang: str = "es") -> bool:
        """
        Sends account confirmation email with a verification link in Pathd solar amber branding.
        Supports both Spanish ('es') and English ('en').
        """
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
        verification_link = f"{frontend_url}/verify-email?token={token}"
        is_en = str(lang).lower().startswith("en")

        if is_en:
            subject = "🚀 Verify your Pathd account"
            heading = f"Hello, {username}! 👋"
            intro = "Thank you for joining <strong>Pathd</strong>, your unified platform to organize, track, and explore your favorite movies, TV shows, anime, books, comics, manga, and video games."
            action_text = "To activate your account and start building your collection, please confirm your email address by clicking the button below:"
            btn_text = "Confirm My Account"
            expiry_text = "This verification link will expire in 24 hours."
            alt_text = "If the button does not work, copy and paste this link into your browser:"
            ignore_text = "If you did not create this account on Pathd, you can safely ignore this message."
            tagline = f"© {settings.PROJECT_NAME} • Your entertainment universe, organized."
        else:
            subject = "🚀 Confirma tu cuenta en Pathd"
            heading = f"¡Hola, {username}! 👋"
            intro = "Gracias por unirte a <strong>Pathd</strong>, tu plataforma para organizar, descubrir y llevar el seguimiento de tus películas, series, animes, libros, cómics, mangas y videojuegos favoritos."
            action_text = "Para activar tu cuenta y empezar a crear tus estanterías, por favor confirma tu dirección de correo electrónico haciendo clic en el siguiente botón:"
            btn_text = "Confirmar mi Cuenta"
            expiry_text = "Este enlace de confirmación expirará en 24 horas."
            alt_text = "Si el botón no funciona, copia y pega este enlace en tu navegador:"
            ignore_text = "Si tú no creaste esta cuenta en Pathd, puedes ignorar este mensaje con total tranquilidad."
            tagline = f"© {settings.PROJECT_NAME} • Tu universo de entretenimiento organizado."

        html_content = f"""
<!DOCTYPE html>
<html lang="{ 'en' if is_en else 'es' }">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{subject}</title>
  <style>
    body {{
      margin: 0;
      padding: 0;
      background-color: #090d16;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #f8fafc;
    }}
    .container {{
      max-width: 560px;
      margin: 40px auto;
      background-color: #121826;
      border: 1px solid rgba(245, 158, 11, 0.22);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.7);
    }}
    .header {{
      background-color: #0d131f;
      padding: 32px 24px;
      text-align: center;
      border-bottom: 1px solid rgba(245, 158, 11, 0.16);
    }}
    .logo-text {{
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #f8fafc;
      text-decoration: none;
    }}
    .logo-accent {{
      color: #f59e0b;
    }}
    .content {{
      padding: 36px 32px;
      line-height: 1.6;
    }}
    .content h2 {{
      margin-top: 0;
      font-size: 22px;
      color: #f8fafc;
      font-weight: 700;
    }}
    .content p {{
      color: #94a3b8;
      font-size: 15px;
      margin: 16px 0;
    }}
    .btn-container {{
      text-align: center;
      margin: 32px 0;
    }}
    .btn {{
      display: inline-block;
      background-color: #f59e0b;
      color: #090d16 !important;
      text-decoration: none;
      padding: 14px 34px;
      font-weight: 700;
      font-size: 15px;
      border-radius: 12px;
      box-shadow: 0 4px 16px rgba(245, 158, 11, 0.35);
    }}
    .footer {{
      padding: 24px 32px;
      background-color: #090d16;
      border-top: 1px solid #1e293b;
      text-align: center;
      font-size: 12px;
      color: #64748b;
    }}
    .alt-link {{
      margin-top: 28px;
      padding-top: 20px;
      border-top: 1px solid #1e293b;
      font-size: 13px;
      color: #64748b;
      word-break: break-all;
    }}
    .alt-link a {{
      color: #f59e0b;
      text-decoration: underline;
    }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="logo-text">Path<span class="logo-accent">d</span></span>
    </div>
    <div class="content">
      <h2>{heading}</h2>
      <p>{intro}</p>
      <p>{action_text}</p>
      
      <div class="btn-container">
        <a href="{verification_link}" class="btn" target="_blank">{btn_text}</a>
      </div>

      <p>{expiry_text}</p>

      <div class="alt-link">
        <p>{alt_text}</p>
        <a href="{verification_link}">{verification_link}</a>
      </div>
    </div>
    <div class="footer">
      <p>{ignore_text}</p>
      <p>{tagline}</p>
    </div>
  </div>
</body>
</html>
        """
        return cls.send_email(
            to_email=to_email,
            subject=subject,
            html_content=html_content
        )

    @classmethod
    def send_email_change_verification(cls, to_email: str, username: str, token: str, lang: str = "es") -> bool:
        """
        Sends an email change confirmation link to the new email address.
        Supports both Spanish ('es') and English ('en').
        """
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
        verification_link = f"{frontend_url}/verify-email?token={token}&mode=change"
        is_en = str(lang).lower().startswith("en")

        if is_en:
            subject = "✉️ Confirm your new email address on Pathd"
            heading = f"Hello, {username}!"
            intro = "We received a request to change the email address associated with your <strong>Pathd</strong> account to this address."
            action_text = "To confirm this change, click the button below:"
            btn_text = "Confirm New Email"
            expiry_text = "This link will expire in 24 hours."
            alt_text = "If the button does not work, copy and paste this link into your browser:"
            ignore_text = "If you did not request this change, you can safely ignore this email."
            tagline = f"© {settings.PROJECT_NAME} • Your entertainment universe, organized."
        else:
            subject = "✉️ Confirma tu nuevo correo en Pathd"
            heading = f"¡Hola, {username}!"
            intro = "Recibimos una solicitud para cambiar el correo electrónico asociado a tu cuenta de <strong>Pathd</strong> a esta dirección."
            action_text = "Para confirmar este cambio, haz clic en el siguiente botón:"
            btn_text = "Confirmar nuevo correo"
            expiry_text = "Este enlace expirará en 24 horas."
            alt_text = "Si el botón no funciona, copia y pega este enlace en tu navegador:"
            ignore_text = "Si tú no solicitaste este cambio, puedes ignorar este mensaje."
            tagline = f"© {settings.PROJECT_NAME} • Tu universo de entretenimiento organizado."

        html_content = f"""
<!DOCTYPE html>
<html lang="{ 'en' if is_en else 'es' }">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#090d16;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
  <div style="max-width:560px;margin:40px auto;background-color:#121826;border:1px solid rgba(245,158,11,0.22);border-radius:16px;overflow:hidden;box-shadow:0 20px 40px rgba(0,0,0,0.7);">
    <div style="background-color:#0d131f;padding:32px 24px;text-align:center;border-bottom:1px solid rgba(245,158,11,0.16);">
      <span style="font-size:32px;font-weight:800;letter-spacing:-0.5px;color:#f8fafc;">Path<span style="color:#f59e0b;">d</span></span>
    </div>
    <div style="padding:36px 32px;line-height:1.6;">
      <h2 style="margin-top:0;font-size:22px;color:#f8fafc;font-weight:700;">{heading}</h2>
      <p style="color:#94a3b8;font-size:15px;margin:16px 0;">{intro}</p>
      <p style="color:#94a3b8;font-size:15px;margin:16px 0;">{action_text}</p>
      <div style="text-align:center;margin:32px 0;">
        <a href="{verification_link}" target="_blank" style="display:inline-block;background-color:#f59e0b;color:#090d16;text-decoration:none;padding:14px 34px;font-weight:700;font-size:15px;border-radius:12px;">{btn_text}</a>
      </div>
      <p style="color:#94a3b8;font-size:15px;margin:16px 0;">{expiry_text}</p>
      <div style="margin-top:28px;padding-top:20px;border-top:1px solid #1e293b;font-size:13px;color:#64748b;word-break:break-all;">
        <p>{alt_text}</p>
        <a href="{verification_link}" style="color:#f59e0b;text-decoration:underline;">{verification_link}</a>
      </div>
    </div>
    <div style="padding:24px 32px;background-color:#090d16;border-top:1px solid #1e293b;text-align:center;font-size:12px;color:#64748b;">
      <p>{ignore_text}</p>
      <p>{tagline}</p>
    </div>
  </div>
</body>
</html>
        """
        return cls.send_email(
            to_email=to_email,
            subject=subject,
            html_content=html_content
        )

    @classmethod
    def send_password_reset_email(cls, to_email: str, username: str, token: str, lang: str = "es") -> bool:
        """
        Sends password reset email with Pathd solar amber branding.
        Supports both Spanish ('es') and English ('en').
        """
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
        reset_link = f"{frontend_url}/reset-password?token={token}"
        is_en = str(lang).lower().startswith("en")

        if is_en:
            subject = "🔑 Reset your Pathd password"
            heading = "Reset your password 🔑"
            intro = f"Hello, <strong>{username}</strong>. We received a request to reset the password for your Pathd account."
            action_text = "Click the button below to choose a new password:"
            btn_text = "Reset My Password"
            expiry_text = "This link is valid for <strong>1 hour</strong> for security reasons."
            alt_text = "If the button does not work, copy and paste this link into your browser:"
            ignore_text = "If you did not request a password reset, you can safely ignore this email; your current password remains secure."
            tagline = f"© {settings.PROJECT_NAME} • Your entertainment universe, organized."
        else:
            subject = "🔑 Restablece tu contraseña en Pathd"
            heading = "Restablecer contraseña 🔑"
            intro = f"Hola, <strong>{username}</strong>. Recibimos una solicitud para restablecer la contraseña de tu cuenta en Pathd."
            action_text = "Haz clic en el siguiente botón para elegir una nueva contraseña:"
            btn_text = "Restablecer mi Contraseña"
            expiry_text = "Este enlace es válido durante <strong>1 hora</strong> por motivos de seguridad."
            alt_text = "Si el botón no funciona, copia y pega este enlace en tu navegador:"
            ignore_text = "Si tú no solicitaste este cambio, puedes ignorar este mensaje; tu contraseña actual seguirá siendo segura."
            tagline = f"© {settings.PROJECT_NAME} • Tu universo de entretenimiento organizado."

        html_content = f"""
<!DOCTYPE html>
<html lang="{ 'en' if is_en else 'es' }">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{subject}</title>
  <style>
    body {{
      margin: 0;
      padding: 0;
      background-color: #090d16;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #f8fafc;
    }}
    .container {{
      max-width: 560px;
      margin: 40px auto;
      background-color: #121826;
      border: 1px solid rgba(245, 158, 11, 0.22);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.7);
    }}
    .header {{
      background-color: #0d131f;
      padding: 32px 24px;
      text-align: center;
      border-bottom: 1px solid rgba(245, 158, 11, 0.16);
    }}
    .logo-text {{
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #f8fafc;
      text-decoration: none;
    }}
    .logo-accent {{
      color: #f59e0b;
    }}
    .content {{
      padding: 36px 32px;
      line-height: 1.6;
    }}
    .content h2 {{
      margin-top: 0;
      font-size: 22px;
      color: #f8fafc;
      font-weight: 700;
    }}
    .content p {{
      color: #94a3b8;
      font-size: 15px;
      margin: 16px 0;
    }}
    .btn-container {{
      text-align: center;
      margin: 32px 0;
    }}
    .btn {{
      display: inline-block;
      background-color: #f59e0b;
      color: #090d16 !important;
      text-decoration: none;
      padding: 14px 34px;
      font-weight: 700;
      font-size: 15px;
      border-radius: 12px;
      box-shadow: 0 4px 16px rgba(245, 158, 11, 0.35);
    }}
    .footer {{
      padding: 24px 32px;
      background-color: #090d16;
      border-top: 1px solid #1e293b;
      text-align: center;
      font-size: 12px;
      color: #64748b;
    }}
    .alt-link {{
      margin-top: 28px;
      padding-top: 20px;
      border-top: 1px solid #1e293b;
      font-size: 13px;
      color: #64748b;
      word-break: break-all;
    }}
    .alt-link a {{
      color: #f59e0b;
      text-decoration: underline;
    }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="logo-text">Path<span class="logo-accent">d</span></span>
    </div>
    <div class="content">
      <h2>{heading}</h2>
      <p>{intro}</p>
      <p>{action_text}</p>
      
      <div class="btn-container">
        <a href="{reset_link}" class="btn" target="_blank">{btn_text}</a>
      </div>

      <p>{expiry_text}</p>

      <div class="alt-link">
        <p>{alt_text}</p>
        <a href="{reset_link}">{reset_link}</a>
      </div>
    </div>
    <div class="footer">
      <p>{ignore_text}</p>
      <p>{tagline}</p>
    </div>
  </div>
</body>
</html>
        """
        return cls.send_email(
            to_email=to_email,
            subject=subject,
            html_content=html_content
        )

    @classmethod
    def send_username_changed_email(cls, to_email: str, old_username: str, new_username: str, lang: str = "es") -> bool:
        """
        Sends email notification when an administrator updates a user's username.
        Supports both Spanish ('es') and English ('en').
        """
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
        login_link = f"{frontend_url}/login"
        is_en = str(lang).lower().startswith("en")

        if is_en:
            subject = "👤 Your Pathd username has been updated"
            heading = "Username updated 👤"
            intro = f"Hello, <strong>{new_username}</strong>. An administrator has updated your username on <strong>Pathd</strong>."
            change_details = f"Your previous username was <code>@{old_username}</code> and your new username is now <strong><code>@{new_username}</code></strong>."
            reassurance = "All your created lists, saved items, progress, reviews, and password remain completely safe and unchanged."
            action_text = "You can now log in using your new username or your email address:"
            btn_text = "Log In to Pathd"
            alt_text = "Or copy and paste this link into your browser:"
            help_text = "If you have questions regarding this change, feel free to reply to this email or contact support at support@pathd.net."
            tagline = f"© {settings.PROJECT_NAME} • Your entertainment universe, organized."
        else:
            subject = "👤 Tu nombre de usuario en Pathd ha sido modificado"
            heading = "Nombre de usuario actualizado 👤"
            intro = f"Hola, <strong>{new_username}</strong>. Un administrador ha actualizado tu nombre de usuario en <strong>Pathd</strong>."
            change_details = f"Tu nombre anterior era <code>@{old_username}</code> y tu nuevo nombre a partir de ahora es <strong><code>@{new_username}</code></strong>."
            reassurance = "Todas tus listas creadas, elementos guardados, progreso, reseñas y tu contraseña siguen intactos y sin cambios."
            action_text = "A partir de este momento puedes iniciar sesión utilizando tu nuevo nombre de usuario o tu correo electrónico:"
            btn_text = "Iniciar Sesión en Pathd"
            alt_text = "O copia y pega este enlace en tu navegador:"
            help_text = "Si tienes dudas sobre este cambio, puedes responder a este correo o contactarnos en support@pathd.net."
            tagline = f"© {settings.PROJECT_NAME} • Tu universo de entretenimiento organizado."

        html_content = f"""
<!DOCTYPE html>
<html lang="{ 'en' if is_en else 'es' }">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{subject}</title>
  <style>
    body {{
      margin: 0;
      padding: 0;
      background-color: #090d16;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #f8fafc;
      -webkit-font-smoothing: antialiased;
    }}
    .container {{
      max-width: 580px;
      margin: 40px auto;
      background: #0d1527;
      border: 1px solid #1e293b;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
    }}
    .header {{
      background: linear-gradient(135deg, #090d16, #111c38);
      padding: 32px 32px 24px;
      text-align: center;
      border-bottom: 1px solid #1e293b;
    }}
    .logo-text {{
      font-size: 28px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #f8fafc;
    }}
    .logo-accent {{
      color: #f59e0b;
    }}
    .content {{
      padding: 36px 32px;
      line-height: 1.6;
      font-size: 15px;
      color: #cbd5e1;
    }}
    h2 {{
      color: #f8fafc;
      font-size: 22px;
      margin-top: 0;
      margin-bottom: 16px;
      font-weight: 700;
    }}
    .highlight-card {{
      background: rgba(245, 158, 11, 0.08);
      border: 1px solid rgba(245, 158, 11, 0.25);
      border-radius: 10px;
      padding: 16px 20px;
      margin: 20px 0;
      color: #f8fafc;
      font-size: 15px;
    }}
    code {{
      background: rgba(0, 0, 0, 0.3);
      padding: 2px 6px;
      border-radius: 4px;
      font-family: monospace;
      color: #f59e0b;
    }}
    .btn-container {{
      text-align: center;
      margin: 32px 0;
    }}
    .btn {{
      display: inline-block;
      background-color: #f59e0b;
      color: #090d16 !important;
      text-decoration: none;
      padding: 14px 34px;
      font-weight: 700;
      font-size: 15px;
      border-radius: 12px;
      box-shadow: 0 4px 16px rgba(245, 158, 11, 0.35);
    }}
    .footer {{
      padding: 24px 32px;
      background-color: #090d16;
      border-top: 1px solid #1e293b;
      text-align: center;
      font-size: 12px;
      color: #64748b;
    }}
    .alt-link {{
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid #1e293b;
      font-size: 13px;
      color: #64748b;
      word-break: break-all;
    }}
    .alt-link a {{
      color: #f59e0b;
      text-decoration: underline;
    }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="logo-text">Path<span class="logo-accent">d</span></span>
    </div>
    <div class="content">
      <h2>{heading}</h2>
      <p>{intro}</p>
      
      <div class="highlight-card">
        {change_details}
      </div>

      <p>{reassurance}</p>
      <p>{action_text}</p>
      
      <div class="btn-container">
        <a href="{login_link}" class="btn" target="_blank">{btn_text}</a>
      </div>

      <p style="font-size: 13px; color: #94a3b8;">{help_text}</p>

      <div class="alt-link">
        <p>{alt_text}</p>
        <a href="{login_link}">{login_link}</a>
      </div>
    </div>
    <div class="footer">
      <p>{tagline}</p>
    </div>
  </div>
</body>
</html>
        """
        return cls.send_email(
            to_email=to_email,
            subject=subject,
            html_content=html_content
        )

    @classmethod
    def send_suspension_email(
        cls,
        to_email: str,
        username: str,
        reason: str,
        suspended_until: Optional[Any] = None,
        lang: str = "es"
    ) -> bool:
        """
        Sends an email notifying the user that their account has been suspended,
        including the reason, duration, appeal contact, and links to terms.
        """
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
        is_en = str(lang).lower().startswith("en")
        safe_reason = reason.strip() if reason else ("Community Guidelines Violation" if is_en else "Infracción de las Normas Comunitarias")

        # Format suspension duration
        if suspended_until:
            try:
                if hasattr(suspended_until, "strftime"):
                    formatted_date = suspended_until.strftime('%d/%m/%Y %H:%M UTC') if not is_en else suspended_until.strftime('%b %d, %Y at %H:%M UTC')
                else:
                    formatted_date = str(suspended_until)
                duration_text = f"Temporal hasta el {formatted_date}" if not is_en else f"Temporary until {formatted_date}"
            except Exception:
                duration_text = str(suspended_until)
        else:
            duration_text = "Permanente (Indefinida)" if not is_en else "Permanent (Indefinite)"

        if is_en:
            subject = "⚠️ Your Pathd account has been suspended"
            heading = f"Hello, {username}"
            intro = "We are writing to notify you that access to your <strong>Pathd</strong> account has been suspended by our moderation team."
            reason_label = "REASON FOR SUSPENSION"
            duration_label = "SUSPENSION DURATION"
            appeal_text = "During this suspension, your access to the platform will be restricted. If you believe this decision was made in error or wish to submit an appeal, you may contact us by replying to this email or reaching out to <a href='mailto:support@pathd.net' style='color: #f59e0b; text-decoration: underline;'>support@pathd.net</a>."
            terms_text = "Terms of Service"
            privacy_text = "Privacy Policy"
            tagline = f"© {settings.PROJECT_NAME} • Moderation and Trust & Safety Team."
        else:
            subject = "⚠️ Tu cuenta en Pathd ha sido suspendida"
            heading = f"Hola, {username}"
            intro = "Te notificamos que el acceso a tu cuenta en <strong>Pathd</strong> ha sido suspendido por el equipo de moderación."
            reason_label = "MOTIVO DE LA SUSPENSIÓN"
            duration_label = "DURACIÓN DE LA SANCIÓN"
            appeal_text = "Durante este período de suspensión, tu acceso a la plataforma permanecerá restringido. Si consideras que se trata de un error o deseas presentar una apelación, puedes responder a este correo o escribirnos a <a href='mailto:support@pathd.net' style='color: #f59e0b; text-decoration: underline;'>support@pathd.net</a>."
            terms_text = "Términos del Servicio"
            privacy_text = "Política de Privacidad"
            tagline = f"© {settings.PROJECT_NAME} • Equipo de Moderación y Seguridad."

        html_content = f"""
<!DOCTYPE html>
<html lang="{ 'en' if is_en else 'es' }">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{subject}</title>
  <style>
    body {{
      margin: 0;
      padding: 0;
      background-color: #090d16;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #f8fafc;
    }}
    .container {{
      max-width: 560px;
      margin: 40px auto;
      background-color: #121826;
      border: 1px solid rgba(239, 68, 68, 0.35);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.7);
    }}
    .header {{
      background-color: #0d131f;
      padding: 30px 24px;
      text-align: center;
      border-bottom: 1px solid rgba(239, 68, 68, 0.25);
    }}
    .logo-text {{
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #f8fafc;
      text-decoration: none;
    }}
    .logo-accent {{
      color: #f59e0b;
    }}
    .content {{
      padding: 36px 32px;
      line-height: 1.6;
    }}
    h2 {{
      color: #ef4444;
      font-size: 22px;
      margin-top: 0;
      margin-bottom: 16px;
      font-weight: 700;
    }}
    p {{
      color: #94a3b8;
      font-size: 15px;
      margin: 16px 0;
    }}
    .highlight-card {{
      background: rgba(239, 68, 68, 0.08);
      border: 1px solid rgba(239, 68, 68, 0.3);
      border-radius: 12px;
      padding: 18px 20px;
      margin: 22px 0;
    }}
    .detail-label {{
      font-size: 11px;
      text-transform: uppercase;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: #ef4444;
      margin-bottom: 4px;
    }}
    .detail-value {{
      font-size: 15px;
      font-weight: 600;
      color: #f8fafc;
      margin-bottom: 14px;
    }}
    .footer {{
      padding: 24px 32px;
      background-color: #090d16;
      border-top: 1px solid #1e293b;
      text-align: center;
      font-size: 12px;
      color: #64748b;
    }}
    .footer-links {{
      margin-top: 12px;
    }}
    .footer-links a {{
      color: #94a3b8;
      text-decoration: underline;
      margin: 0 8px;
    }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="logo-text">Path<span class="logo-accent">d</span></span>
    </div>
    <div class="content">
      <h2>{heading}</h2>
      <p>{intro}</p>
      
      <div class="highlight-card">
        <div class="detail-label">{reason_label}</div>
        <div class="detail-value">{safe_reason}</div>
        
        <div class="detail-label">{duration_label}</div>
        <div class="detail-value" style="margin-bottom: 0;">{duration_text}</div>
      </div>

      <p>{appeal_text}</p>
    </div>
    <div class="footer">
      <p style="margin: 0;">{tagline}</p>
      <div class="footer-links">
        <a href="{frontend_url}/terms">{terms_text}</a>
        <span>•</span>
        <a href="{frontend_url}/privacy">{privacy_text}</a>
      </div>
    </div>
  </div>
</body>
</html>
        """
        return cls.send_email(
            to_email=to_email,
            subject=subject,
            html_content=html_content
        )

