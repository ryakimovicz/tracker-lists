import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../api/client';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';

import { 
  User, 
  Bell,
  Lock, 
  Eye, 
  ShieldAlert, 
  CheckCircle, 
  AlertCircle, 
  FileText, 
  Upload,
  Shield, 
  Trash2, 
  X, 
  EyeOff, 
  Globe, 
  Sun, 
  Moon, 
  Monitor, 
  Crown,
  Clock,
  LogOut,
  CreditCard,
  ExternalLink,
  RotateCcw
} from 'lucide-react';

import { ProModal } from '../components/ProModal';
import { getUserPlanTier, canUseAntiSpoiler, canUseComicAntiSpoiler } from '../utils/planPermissions';
import { ConfirmModal } from '../components/ConfirmModal';

export const SettingsPage: React.FC = () => {
  const { user, refreshProfile, logout } = useAuth();
  const { language, setLanguage, t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isEs = language === 'es';
  const isBackdropMouseDownRef = useRef(false);

  // Modal state handled via history.state (keeps URL clean without ?modal=...)
  type SettingsModalName = 'delete' | 'cancel_subscription' | 'logout' | 'edit_username' | 'change_password';
  const [activeModal, setActiveModal] = useState<SettingsModalName | null>(() => {
    const legacy = searchParams.get('modal');
    if (
      legacy === 'delete' ||
      legacy === 'cancel_subscription' ||
      legacy === 'logout' ||
      legacy === 'edit_username' ||
      legacy === 'change_password'
    ) return legacy;
    return null;
  });
  const modalPushedHistoryRef = useRef(false);

  const openModal = (modalName: SettingsModalName) => {
    setActiveModal(modalName);
    if (typeof window !== 'undefined' && !modalPushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), settingsModal: modalName },
        '',
        window.location.href
      );
      modalPushedHistoryRef.current = true;
    }
  };

  const closeModal = () => {
    setActiveModal(null);
    if (typeof window !== 'undefined' && modalPushedHistoryRef.current && window.history.state?.settingsModal) {
      modalPushedHistoryRef.current = false;
      window.history.back();
    }
    if (searchParams.has('modal')) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('modal');
      setSearchParams(newParams, { replace: true });
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const stateModal = window.history.state?.settingsModal as SettingsModalName | undefined;
      if (stateModal) {
        modalPushedHistoryRef.current = true;
        setActiveModal(stateModal);
      } else {
        modalPushedHistoryRef.current = false;
        setActiveModal(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const modalParam = activeModal;

  // Modal states
  const showDeleteModal = modalParam === 'delete';
  const showCancelSubModal = modalParam === 'cancel_subscription';
  const showLogoutModal = modalParam === 'logout';
  const showEditUsernameModal = modalParam === 'edit_username';
  const showChangePasswordModal = modalParam === 'change_password';
  const [showProModal, setShowProModal] = useState(false);

  useEffect(() => {
    if (showDeleteModal || showCancelSubModal || showLogoutModal || showEditUsernameModal || showChangePasswordModal) {
      const originalStyle = window.getComputedStyle(document.body).overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalStyle;
      };
    }
  }, [showDeleteModal, showCancelSubModal, showLogoutModal, showEditUsernameModal, showChangePasswordModal]);

  // Subscription management
  const [cancelSubLoading, setCancelSubLoading] = useState(false);
  const [cancelSubMsg, setCancelSubMsg] = useState<string | null>(null);
  const [cancelSubError, setCancelSubError] = useState<string | null>(null);
  const [cancellationFeedback, setCancellationFeedback] = useState<string>('');
  const [portalLoading, setPortalLoading] = useState(false);
  const [paymentMethodLoading, setPaymentMethodLoading] = useState(false);
  const [reactivateLoading, setReactivateLoading] = useState(false);
  const [cancelScheduledLoading, setCancelScheduledLoading] = useState(false);
  const [liveSubStatus, setLiveSubStatus] = useState<{
    has_subscription: boolean;
    status?: string | null;
    cancel_at_next_billing_date?: boolean;
    next_billing_date?: string | null;
    recurring_pre_tax_amount?: number | null;
    currency?: string | null;
    has_payment_method?: boolean;
    scheduled_change?: {
      plan_tier: string;
      billing_cycle: string;
      effective_at?: string | null;
    } | null;
  } | null>(null);

  const fetchLiveSubscriptionStatus = async () => {
    if (!user?.has_active_subscription && !(user?.is_pro && user?.is_pro_cancelled)) {
      setLiveSubStatus(null);
      return;
    }
    try {
      const res = await apiClient.get('/payments/subscription-status');
      setLiveSubStatus(res.data || null);
    } catch {
      // ignore non-critical status preview failure
    }
  };

  useEffect(() => {
    fetchLiveSubscriptionStatus();
  }, [user?.has_active_subscription, user?.is_pro, user?.is_pro_cancelled, user?.plan_tier, user?.billing_cycle]);

  const executeCancelSubscription = async () => {
    setCancelSubLoading(true);
    setCancelSubMsg(null);
    setCancelSubError(null);
    try {
      const res = await apiClient.post('/payments/cancel-subscription', {
        ...(cancellationFeedback ? { cancellation_feedback: cancellationFeedback } : {})
      });
      if (res.data?.status === 'cancelled_at_period_end') {
        setCancelSubMsg(
          isEs
            ? 'Tu suscripción ha sido cancelada. Mantendrás todos los beneficios de tu plan hasta que finalice tu período ya abonado y no se te volverá a cobrar.'
            : 'Your subscription has been cancelled. You will retain all your plan benefits until the end of your paid billing period, and you will not be charged again.'
        );
      } else {
        setCancelSubMsg(
          isEs
            ? 'Suscripción cancelada con éxito.'
            : 'Subscription cancelled successfully.'
        );
      }
      setCancellationFeedback('');
      await refreshProfile();
      await fetchLiveSubscriptionStatus();
      closeModal();
    } catch (err: any) {
      setCancelSubError(err.response?.data?.detail || (isEs ? 'Error al cancelar la suscripción.' : 'Error cancelling subscription.'));
    } finally {
      setCancelSubLoading(false);
    }
  };

  const handleReactivateSubscription = async () => {
    setReactivateLoading(true);
    setCancelSubMsg(null);
    setCancelSubError(null);
    try {
      await apiClient.post('/payments/reactivate-subscription');
      setCancelSubMsg(
        isEs
          ? 'Renovación automática reactivada. Tu suscripción continuará normalmente.'
          : 'Auto-renewal restored. Your subscription will continue normally.'
      );
      await refreshProfile();
      await fetchLiveSubscriptionStatus();
    } catch (err: any) {
      setCancelSubError(err.response?.data?.detail || (isEs ? 'No se pudo reactivar la suscripción.' : 'Could not reactivate subscription.'));
    } finally {
      setReactivateLoading(false);
    }
  };

  const handleOpenBillingPortal = async () => {
    setPortalLoading(true);
    setCancelSubError(null);
    try {
      const res = await apiClient.post('/payments/customer-portal');
      if (res.data?.link) {
        window.location.href = res.data.link;
      } else {
        throw new Error('No portal link');
      }
    } catch (err: any) {
      setCancelSubError(err.response?.data?.detail || (isEs ? 'No se pudo abrir el portal de facturación.' : 'Could not open billing portal.'));
      setPortalLoading(false);
    }
  };

  const handleUpdatePaymentMethod = async () => {
    setPaymentMethodLoading(true);
    setCancelSubError(null);
    try {
      const res = await apiClient.post('/payments/update-payment-method');
      if (res.data?.payment_link) {
        window.location.href = res.data.payment_link;
      } else {
        throw new Error('No payment link');
      }
    } catch (err: any) {
      setCancelSubError(err.response?.data?.detail || (isEs ? 'No se pudo abrir la actualización de método de pago.' : 'Could not open payment method update.'));
      setPaymentMethodLoading(false);
    }
  };

  const handleCancelScheduledPlanChange = async () => {
    setCancelScheduledLoading(true);
    setCancelSubMsg(null);
    setCancelSubError(null);
    try {
      await apiClient.delete('/payments/cancel-scheduled-plan-change');
      setCancelSubMsg(
        isEs
          ? 'Cambio de plan programado cancelado. Mantendrás tu plan actual.'
          : 'Scheduled plan change cancelled. You will stay on your current plan.'
      );
      await fetchLiveSubscriptionStatus();
    } catch (err: any) {
      setCancelSubError(err.response?.data?.detail || (isEs ? 'No se pudo cancelar el cambio programado.' : 'Could not cancel scheduled plan change.'));
    } finally {
      setCancelScheduledLoading(false);
    }
  };

  const handleCancelSubscription = () => {
    openModal('cancel_subscription');
  };

  // Username form state
  const [username, setUsername] = useState(user?.username || '');
  const [isUpdatingUsername, setIsUpdatingUsername] = useState(false);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Delete account modal state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const translateSettingsError = (rawDetail: any, fallback: string): string => {
    if (!rawDetail || typeof rawDetail !== 'string') return fallback;
    if (isEs) {
      if (/username already taken/i.test(rawDetail)) return 'Ese nombre de usuario ya está en uso.';
      if (/incorrect current password/i.test(rawDetail)) return 'La contraseña actual es incorrecta.';
      if (/at least 3/i.test(rawDetail)) return 'El nombre de usuario debe tener al menos 3 caracteres.';
      if (/at most 50/i.test(rawDetail)) return 'El nombre de usuario no puede superar los 50 caracteres.';
      if (/only contain|invalid characters/i.test(rawDetail)) return 'El nombre de usuario contiene caracteres no permitidos.';
    }
    return rawDetail;
  };

  const handleUpdateUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || username === user?.username) return;
    setIsUpdatingUsername(true);
    try {
      await apiClient.put('/users/me/username', { username: username.trim() });
      await refreshProfile();
      closeModal();
      showSettingsToast(
        'success',
        isEs ? 'Nombre de usuario actualizado con éxito.' : 'Username updated successfully.'
      );
    } catch (err: any) {
      showSettingsToast(
        'error',
        translateSettingsError(
          err.response?.data?.detail,
          isEs ? 'Error al actualizar el nombre de usuario.' : 'Failed to update username.'
        )
      );
    } finally {
      setIsUpdatingUsername(false);
    }
  };

  // Privacy state (Public vs Private)
  const [isPrivate, setIsPrivate] = useState<boolean>(Boolean((user as any)?.is_private));
  const [privacyLoading, setPrivacyLoading] = useState(false);
  const [privacyMsg, setPrivacyMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Anti-spoilers state (Blur unwatched episode thumbnails & unread comic covers)
  const [blurUnwatched, setBlurUnwatched] = useState<boolean>(Boolean(user?.is_pro && user?.blur_unwatched_episodes));
  const [blurUnreadComics, setBlurUnreadComics] = useState<boolean>(Boolean(user?.is_pro && user?.blur_unread_comics));
  const [blurLoading, setBlurLoading] = useState(false);
  const [settingsToast, setSettingsToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  const showSettingsToast = (type: 'success' | 'error', text: string) => {
    setSettingsToast({ type, text });
    if (toastTimeoutRef.current) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => {
      setSettingsToast(null);
      toastTimeoutRef.current = null;
    }, 3400);
  };

  // Release notifications state (available for all users)
  const [notifyReleases, setNotifyReleases] = useState<boolean>(user?.notify_releases !== false);
  const [notifyReleasesLoading, setNotifyReleasesLoading] = useState(false);
  const [notifyReleasesMsg, setNotifyReleasesMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    refreshProfile();
  }, []);

  useEffect(() => {
    if (user) {
      setIsPrivate(Boolean((user as any)?.is_private));
      setBlurUnwatched(Boolean(user?.is_pro && user?.blur_unwatched_episodes));
      setBlurUnreadComics(Boolean(user?.is_pro && user?.blur_unread_comics));
      setNotifyReleases(user?.notify_releases !== false);
      setUsername(user.username || '');
    }
  }, [user]);

  const handleToggleNotifyReleases = async (newVal: boolean) => {
    setNotifyReleasesLoading(true);
    setNotifyReleasesMsg(null);
    try {
      await apiClient.put('/users/me', { notify_releases: newVal });
      setNotifyReleases(newVal);
      await refreshProfile();
      setNotifyReleasesMsg({
        type: 'success',
        text: isEs
          ? (newVal ? 'Notificaciones de estrenos activadas.' : 'Notificaciones de estrenos desactivadas.')
          : (newVal ? 'Release notifications enabled.' : 'Release notifications disabled.')
      });
    } catch (err: any) {
      setNotifyReleasesMsg({
        type: 'error',
        text: err.response?.data?.detail || (isEs ? 'Error al actualizar preferencia.' : 'Error updating preference.')
      });
    } finally {
      setNotifyReleasesLoading(false);
    }
  };

  const isAntiSpoilerEnabled = blurUnwatched || blurUnreadComics;

  const formatGiftTimeRemaining = (expiresAt: string): string => {
    const diffMs = new Date(expiresAt).getTime() - Date.now();
    if (Number.isNaN(diffMs) || diffMs <= 0) {
      return isEs ? 'Vence hoy' : 'Expires today';
    }
    const totalHours = Math.ceil(diffMs / 3600000);
    const totalDays = Math.ceil(diffMs / 86400000);
    if (totalDays >= 365) {
      const years = Math.floor(totalDays / 365);
      const months = Math.floor((totalDays % 365) / 30);
      if (isEs) {
        const yPart = years === 1 ? '1 año' : `${years} años`;
        const mPart = months > 0 ? (months === 1 ? ' y 1 mes' : ` y ${months} meses`) : '';
        return `${years === 1 ? 'Queda' : 'Quedan'} ${yPart}${mPart}`;
      }
      const yPart = years === 1 ? '1 year' : `${years} years`;
      const mPart = months > 0 ? (months === 1 ? ', 1 month' : `, ${months} months`) : '';
      return `${yPart}${mPart} left`;
    }
    if (totalDays >= 60) {
      const months = Math.floor(totalDays / 30);
      return isEs ? `Quedan ${months} meses` : `${months} months left`;
    }
    if (totalDays >= 2) {
      return isEs ? `Quedan ${totalDays} días` : `${totalDays} days left`;
    }
    if (totalDays === 1) {
      return isEs ? 'Queda 1 día' : '1 day left';
    }
    if (totalHours >= 2) {
      return isEs ? `Quedan ${totalHours} horas` : `${totalHours} hours left`;
    }
    return isEs ? 'Menos de 1 hora' : 'Less than 1 hour';
  };

  const handleToggleAntiSpoilerMaster = async (enable: boolean) => {
    if (!enable) {
      if (!isAntiSpoilerEnabled) return;
      setBlurLoading(true);
      try {
        await apiClient.put('/users/me', { blur_unwatched_episodes: false, blur_unread_comics: false });
        setBlurUnwatched(false);
        setBlurUnreadComics(false);
        await refreshProfile();
        showSettingsToast(
          'success',
          isEs ? 'Anti-spoilers desactivado.' : 'Anti-spoilers disabled.'
        );
      } catch (err: any) {
        showSettingsToast(
          'error',
          err.response?.data?.detail || (isEs ? 'Error al actualizar la preferencia.' : 'Failed to update setting.')
        );
      } finally {
        setBlurLoading(false);
      }
      return;
    }

    if (isAntiSpoilerEnabled) return;
    if (canUseAntiSpoiler(user)) {
      setBlurLoading(true);
      try {
        await apiClient.put('/users/me', { blur_unwatched_episodes: true });
        setBlurUnwatched(true);
        await refreshProfile();
        showSettingsToast(
          'success',
          isEs ? 'Anti-spoilers activado (solo episodios).' : 'Anti-spoilers enabled (episodes only).'
        );
      } catch (err: any) {
        showSettingsToast(
          'error',
          err.response?.data?.detail || (isEs ? 'Error al actualizar la preferencia.' : 'Failed to update setting.')
        );
      } finally {
        setBlurLoading(false);
      }
    } else if (canUseComicAntiSpoiler(user)) {
      setBlurLoading(true);
      try {
        await apiClient.put('/users/me', { blur_unread_comics: true });
        setBlurUnreadComics(true);
        await refreshProfile();
        showSettingsToast(
          'success',
          isEs ? 'Anti-spoilers activado (solo cómics).' : 'Anti-spoilers enabled (comics only).'
        );
      } catch (err: any) {
        showSettingsToast(
          'error',
          err.response?.data?.detail || (isEs ? 'Error al actualizar la preferencia.' : 'Failed to update setting.')
        );
      } finally {
        setBlurLoading(false);
      }
    } else {
      setShowProModal(true);
    }
  };

  const handleToggleBlurUnwatched = async (newVal: boolean) => {
    if (!canUseAntiSpoiler(user)) {
      if (newVal) {
        setShowProModal(true);
      }
      return;
    }
    setBlurLoading(true);
    try {
      await apiClient.put('/users/me', { blur_unwatched_episodes: newVal });
      setBlurUnwatched(newVal);
      await refreshProfile();
      showSettingsToast(
        'success',
        isEs
          ? (newVal ? 'Anti-spoilers de episodios activado.' : 'Anti-spoilers de episodios desactivado.')
          : (newVal ? 'Episode anti-spoilers enabled.' : 'Episode anti-spoilers disabled.')
      );
    } catch (err: any) {
      showSettingsToast(
        'error',
        err.response?.data?.detail || (isEs ? 'Error al actualizar la preferencia.' : 'Failed to update setting.')
      );
    } finally {
      setBlurLoading(false);
    }
  };

  const handleToggleBlurUnreadComics = async (newVal: boolean) => {
    if (!canUseComicAntiSpoiler(user)) {
      if (newVal) {
        setShowProModal(true);
      }
      return;
    }
    setBlurLoading(true);
    try {
      await apiClient.put('/users/me', { blur_unread_comics: newVal });
      setBlurUnreadComics(newVal);
      await refreshProfile();
      showSettingsToast(
        'success',
        isEs
          ? (newVal ? 'Anti-spoilers de cómics activado.' : 'Anti-spoilers de cómics desactivado.')
          : (newVal ? 'Comic anti-spoilers enabled.' : 'Comic anti-spoilers disabled.')
      );
    } catch (err: any) {
      showSettingsToast(
        'error',
        err.response?.data?.detail || (isEs ? 'Error al actualizar la preferencia.' : 'Failed to update setting.')
      );
    } finally {
      setBlurLoading(false);
    }
  };

  const handleTogglePrivacy = async (newVal: boolean) => {
    setPrivacyLoading(true);
    setPrivacyMsg(null);
    try {
      await apiClient.put('/users/me/privacy', { is_private: newVal });
      setIsPrivate(newVal);
      await refreshProfile();
      setPrivacyMsg({
        type: 'success',
        text: isEs
          ? (newVal ? 'Tu perfil ahora es privado. Los usuarios deberán solicitar seguirte.' : 'Tu perfil ahora es público.')
          : (newVal ? 'Your profile is now Private. Users must request to follow you.' : 'Your profile is now Public.')
      });
    } catch (err: any) {
      setPrivacyMsg({
        type: 'error',
        text: err.response?.data?.detail || (isEs ? 'Error al actualizar la privacidad.' : 'Failed to update privacy.')
      });
    } finally {
      setPrivacyLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) return;
    if (newPassword.length < 6) {
      showSettingsToast(
        'error',
        isEs ? 'La nueva contraseña debe tener al menos 6 caracteres.' : 'New password must be at least 6 characters long.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      showSettingsToast(
        'error',
        isEs ? 'Las contraseñas no coinciden.' : 'Passwords do not match.'
      );
      return;
    }
    setIsUpdatingPassword(true);
    try {
      await apiClient.put('/users/me/password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      closeModal();
      showSettingsToast(
        'success',
        isEs ? 'Contraseña actualizada correctamente.' : 'Password updated successfully.'
      );
    } catch (err: any) {
      showSettingsToast(
        'error',
        translateSettingsError(
          err.response?.data?.detail,
          isEs ? 'Contraseña actual incorrecta.' : 'Current password is incorrect.'
        )
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== user?.username) {
      setDeleteError(
        isEs
          ? `Debes escribir exactamente "${user?.username}" para confirmar.`
          : `You must type exactly "${user?.username}" to confirm.`
      );
      return;
    }

    setIsDeleting(true);
    setDeleteError('');
    try {
      await apiClient.delete('/users/me');
      await logout();
      navigate('/');
    } catch (err: any) {
      setDeleteError(
        err.response?.data?.detail || (isEs ? 'Error al eliminar la cuenta.' : 'Failed to delete account.')
      );
      setIsDeleting(false);
    }
  };

  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/login');
    } catch (err) {
      console.error('Failed to log out:', err);
    } finally {
      setIsLoggingOut(false);
      closeModal();
    }
  };

  return (
    <div className="settings-page-container" style={{ width: '100%', maxWidth: '800px', margin: '2rem auto', padding: '1rem 1.5rem', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
        {/* Section 0: Administration (Admins Only - Top of Page) */}
        {user?.is_admin && (
          <div
            className="glass-card"
            style={{
              padding: '2rem',
              borderRadius: '16px',
              border: '1px solid var(--border-color)',
              background: 'linear-gradient(135deg, var(--bg-secondary) 0%, rgba(59, 130, 246, 0.05) 100%)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                <Shield size={20} color="var(--accent-primary)" />
                {isEs ? 'Panel de control' : 'Control Panel'}
              </h2>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '0.2rem 0.55rem',
                  borderRadius: '20px',
                  background: 'color-mix(in srgb, var(--accent-primary) 14%, transparent)',
                  color: 'var(--accent-primary)',
                  border: '1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent)'
                }}
              >
                ADMIN
              </span>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.5 }}>
              {isEs
                ? 'Acceso a la gestión global de usuarios, reportes de contenido, obras, reseñas y moderación de la comunidad.'
                : 'Access global user management, content reports, media items, reviews, and community moderation.'}
            </p>
            <Link
              to="/admin"
              className="btn-primary"
              style={{
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.65rem 1.35rem',
                fontSize: '0.9rem',
                fontWeight: 600
              }}
            >
              <Shield size={16} />
              <span>{isEs ? 'Abrir panel de control' : 'Open Control Panel'}</span>
            </Link>
          </div>
        )}

        {/* Section 1: Theme */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: 0 }}>
            <Sun size={20} color="var(--accent-primary)" />
            {isEs ? 'Tema' : 'Theme'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
            {isEs
              ? 'Personaliza el esquema visual de la interfaz según tu preferencia.'
              : 'Customize the visual scheme of the interface to your preference.'}
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', width: '100%' }}>
            {[
              { id: 'light', label: isEs ? 'Claro' : 'Light', icon: Sun },
              { id: 'system', label: isEs ? 'Sistema' : 'System', icon: Monitor },
              { id: 'dark', label: isEs ? 'Oscuro' : 'Dark', icon: Moon },
            ].map((item) => {
              const Icon = item.icon;
              const isSelected = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id as any)}
                  aria-label={item.label}
                  title={item.label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.85rem 1rem',
                    borderRadius: '12px',
                    border: isSelected ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: isSelected ? 'var(--border-glow)' : 'var(--bg-secondary)',
                    color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <Icon size={20} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: Language */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: 0 }}>
            <Globe size={20} color="var(--accent-primary)" />
            {isEs ? 'Idioma' : 'Language'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
            {isEs
              ? 'Selecciona el idioma principal para los textos de la plataforma.'
              : 'Select the primary language for the platform interface.'}
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: '0.75rem' }}>
            {[
              { id: 'es', label: 'Español' },
              { id: 'en', label: 'English' },
            ].map((item) => {
              const isSelected = language === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLanguage(item.id as any)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.85rem 1rem',
                    borderRadius: '12px',
                    border: isSelected ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: isSelected ? 'var(--border-glow)' : 'var(--bg-secondary)',
                    color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)',
                    fontWeight: isSelected ? 600 : 500,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3: Account Privacy (Public vs Private) */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
              <Lock size={20} color="var(--accent-primary)" />
              {isEs ? 'Privacidad del perfil' : 'Profile Privacy'}
            </h2>
            <span
              style={{
                fontSize: '0.78rem',
                padding: '0.2rem 0.65rem',
                borderRadius: '12px',
                background: isPrivate ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                color: isPrivate ? '#ef4444' : '#10b981',
                border: `1px solid ${isPrivate ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                fontWeight: 700
              }}
            >
              {isPrivate ? (isEs ? 'Cuenta privada' : 'Private Account') : (isEs ? 'Cuenta pública' : 'Public Account')}
            </span>
          </div>

          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.5 }}>
            {isEs
              ? 'Controla quién puede ver tu actividad cultural, listas y perfil. En modo privado, los usuarios deberán enviarte una solicitud de seguimiento que deberás aprobar.'
              : 'Control who can view your cultural activity, lists, and profile. When private, users must send you a follow request that you can approve.'}
          </p>

          {privacyMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                marginBottom: '1rem',
                fontSize: '0.85rem',
                background: privacyMsg.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                color: privacyMsg.type === 'success' ? '#10b981' : '#ef4444',
                border: `1px solid ${privacyMsg.type === 'success' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
              }}
            >
              {privacyMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{privacyMsg.text}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '1rem' }}>
            {/* Public Option */}
            <div
              onClick={() => !privacyLoading && handleTogglePrivacy(false)}
              style={{
                padding: '1.25rem',
                borderRadius: '12px',
                border: !isPrivate ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: !isPrivate ? 'var(--border-glow)' : 'var(--bg-secondary)',
                cursor: privacyLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: '1rem', color: !isPrivate ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  {isEs ? 'Perfil público (recomendado)' : 'Public Profile (Recommended)'}
                </span>
                {!isPrivate && <CheckCircle size={18} color="var(--accent-primary)" />}
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isEs
                  ? 'Cualquiera puede seguirte con 1 clic, ver tus guías públicas y tu actividad aparecerá en el feed de Descubrir.'
                  : 'Anyone can follow you in 1 click, view your public guides, and your updates can appear in Discover.'}
              </p>
            </div>

            {/* Private Option */}
            <div
              onClick={() => !privacyLoading && handleTogglePrivacy(true)}
              style={{
                padding: '1.25rem',
                borderRadius: '12px',
                border: isPrivate ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: isPrivate ? 'var(--border-glow)' : 'var(--bg-secondary)',
                cursor: privacyLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: '1rem', color: isPrivate ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  {isEs ? 'Perfil privado' : 'Private Profile'}
                </span>
                {isPrivate && <CheckCircle size={18} color="var(--accent-primary)" />}
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isEs
                  ? 'Solo tus seguidores aprobados pueden ver tus listas y actividad. Quienes no te sigan deberán enviar solicitud.'
                  : 'Only approved followers can view your lists and activity. Strangers must request to follow you.'}
              </p>
              <div style={{ marginTop: '0.25rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-color)', fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Eye size={13} style={{ flexShrink: 0 }} />
                <span>
                  {isEs
                    ? 'Tus reseñas y comentarios en espacios públicos seguirán siendo visibles.'
                    : 'Your reviews and comments in public spaces will remain visible.'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Release Notifications (all users) */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
              <Bell size={20} color="var(--accent-primary)" />
              {isEs ? 'Notificaciones de estrenos y nuevos episodios' : 'Release & New Episode Notifications'}
            </h2>
            <span
              style={{
                fontSize: '0.78rem',
                fontWeight: 600,
                padding: '0.25rem 0.65rem',
                borderRadius: '12px',
                background: notifyReleases ? 'rgba(16, 185, 129, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                color: notifyReleases ? '#10b981' : 'var(--text-secondary)',
                border: `1px solid ${notifyReleases ? 'rgba(16, 185, 129, 0.3)' : 'var(--border-color)'}`
              }}
            >
              {notifyReleases ? (isEs ? 'Activadas' : 'Enabled') : (isEs ? 'Desactivadas' : 'Disabled')}
            </span>
          </div>

          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.5 }}>
            {isEs
              ? 'Recibe avisos cuando se estrenen películas, juegos, libros o mangas de tu estantería, y cuando salgan nuevos episodios de series/animes o nuevos números de cómics que sigues.'
              : 'Get notified when movies, games, books, or manga on your shelf release, and when new episodes of series/anime or new comic issues come out.'}
          </p>

          {notifyReleasesMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                marginBottom: '1rem',
                fontSize: '0.85rem',
                background: notifyReleasesMsg.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                color: notifyReleasesMsg.type === 'success' ? '#10b981' : '#ef4444',
                border: `1px solid ${notifyReleasesMsg.type === 'success' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
              }}
            >
              {notifyReleasesMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{notifyReleasesMsg.text}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '1rem' }}>
            <div
              onClick={() => !notifyReleasesLoading && handleToggleNotifyReleases(true)}
              style={{
                padding: '1.25rem',
                borderRadius: '12px',
                border: notifyReleases ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: notifyReleases ? 'var(--border-glow)' : 'var(--bg-secondary)',
                cursor: notifyReleasesLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: '1rem', color: notifyReleases ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  {isEs ? 'Activadas (Predeterminado)' : 'Enabled (Default)'}
                </span>
                {notifyReleases && <CheckCircle size={18} color="var(--accent-primary)" />}
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isEs
                  ? 'Te avisaremos en la campana sobre los estrenos y lanzamientos de tus obras seguidas.'
                  : 'We will notify you in the bell icon about releases from your followed works.'}
              </p>
            </div>

            <div
              onClick={() => !notifyReleasesLoading && handleToggleNotifyReleases(false)}
              style={{
                padding: '1.25rem',
                borderRadius: '12px',
                border: !notifyReleases ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: !notifyReleases ? 'var(--border-glow)' : 'var(--bg-secondary)',
                cursor: notifyReleasesLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: '1rem', color: !notifyReleases ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  {isEs ? 'Desactivadas' : 'Disabled'}
                </span>
                {!notifyReleases && <CheckCircle size={18} color="var(--accent-primary)" />}
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isEs
                  ? 'Solo recibirás notificaciones sociales (me gusta, comentarios y seguidores).'
                  : 'You will only receive social notifications (likes, comments, and followers).'}
              </p>
            </div>
          </div>
        </div>

        {/* Section 4: Anti-spoilers (Blur unwatched episodes) */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                <EyeOff size={20} color="var(--accent-primary)" />
                {isEs ? 'Anti-Spoilers: Desenfocar Portadas' : 'Anti-Spoilers: Blur Covers'}
              </h2>
              <span
                style={{
                  fontSize: '0.65rem',
                  background: 'rgba(245, 158, 11, 0.15)',
                  color: '#f59e0b',
                  padding: '0.15rem 0.45rem',
                  borderRadius: '4px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  border: '1px solid rgba(245, 158, 11, 0.3)'
                }}
              >
                <Crown size={13} />
                PREMIUM
              </span>
            </div>
            {(() => {
              const anyBlurOn = blurUnwatched || blurUnreadComics;
              const badgeLabel = blurUnwatched && blurUnreadComics
                ? (isEs ? 'Episodios y cómics' : 'Episodes & comics')
                : blurUnwatched
                  ? (isEs ? 'Solo episodios' : 'Episodes only')
                  : blurUnreadComics
                    ? (isEs ? 'Solo cómics' : 'Comics only')
                    : (isEs ? 'Desactivado' : 'Disabled');
              return (
                <span
                  style={{
                    fontSize: '0.78rem',
                    padding: '0.2rem 0.65rem',
                    borderRadius: '12px',
                    background: anyBlurOn ? 'rgba(16, 185, 129, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                    color: anyBlurOn ? '#10b981' : 'var(--text-muted)',
                    border: `1px solid ${anyBlurOn ? 'rgba(16, 185, 129, 0.3)' : 'var(--border-color)'}`,
                    fontWeight: 700
                  }}
                >
                  {badgeLabel}
                </span>
              );
            })()}
          </div>

          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.5 }}>
            {isEs
              ? 'Elige qué portadas desenfocar para evitar spoilers en lo que aún no viste o leíste. Al hacer clic sobre una portada desenfocada podrás revelarla individualmente.'
              : 'Choose which covers to blur to avoid spoilers for unwatched or unread items. Clicking any blurred cover will reveal it individually.'}
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '1rem' }}>
            {/* Disabled Option */}
            <div
              onClick={() => !blurLoading && handleToggleAntiSpoilerMaster(false)}
              style={{
                padding: '1.25rem',
                borderRadius: '12px',
                border: !isAntiSpoilerEnabled ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: !isAntiSpoilerEnabled ? 'var(--border-glow)' : 'var(--bg-secondary)',
                cursor: blurLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: '1rem', color: !isAntiSpoilerEnabled ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  {isEs ? 'Mostrar nítidas (Predeterminado)' : 'Show sharp (Default)'}
                </span>
                {!isAntiSpoilerEnabled && <CheckCircle size={18} color="var(--accent-primary)" />}
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isEs
                  ? 'Todas las miniaturas y portadas se verán con normalidad sin importar si fueron vistas o leídas.'
                  : 'All thumbnails and covers are displayed normally regardless of whether they were watched or read.'}
              </p>
            </div>

            {/* Enabled Option */}
            <div
              onClick={() => !blurLoading && handleToggleAntiSpoilerMaster(true)}
              style={{
                padding: '1.25rem',
                borderRadius: '12px',
                border: isAntiSpoilerEnabled ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: isAntiSpoilerEnabled ? 'var(--border-glow)' : 'var(--bg-secondary)',
                cursor: blurLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: '1rem', color: isAntiSpoilerEnabled ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  {isEs ? 'Desenfocar portadas' : 'Blur covers'}
                </span>
                {isAntiSpoilerEnabled && <CheckCircle size={18} color="var(--accent-primary)" />}
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isEs
                  ? 'Aplica un filtro de desenfoque a lo que aún no viste o leíste. Haz clic para revelar cuando quieras.'
                  : 'Applies a blur filter to unwatched or unread items. Click any cover to reveal it whenever you want.'}
              </p>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              marginTop: '0.85rem',
              opacity: isAntiSpoilerEnabled ? 1 : 0.45,
              transition: 'opacity 0.2s ease',
            }}
          >
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.5rem 0.9rem',
                borderRadius: '10px',
                border: blurUnwatched && isAntiSpoilerEnabled ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: blurUnwatched && isAntiSpoilerEnabled ? 'var(--border-glow)' : 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: '0.86rem',
                fontWeight: 600,
                cursor: !isAntiSpoilerEnabled || blurLoading ? 'not-allowed' : 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={blurUnwatched}
                disabled={!isAntiSpoilerEnabled || blurLoading}
                onChange={(e) => handleToggleBlurUnwatched(e.target.checked)}
                style={{ accentColor: 'var(--accent-primary)', cursor: !isAntiSpoilerEnabled || blurLoading ? 'not-allowed' : 'pointer', margin: 0 }}
              />
              <span>{isEs ? 'Episodios (Series y Animes)' : 'Episodes (Series & Anime)'}</span>
            </label>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.5rem 0.9rem',
                borderRadius: '10px',
                border: blurUnreadComics && isAntiSpoilerEnabled ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                background: blurUnreadComics && isAntiSpoilerEnabled ? 'var(--border-glow)' : 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: '0.86rem',
                fontWeight: 600,
                cursor: !isAntiSpoilerEnabled || blurLoading ? 'not-allowed' : 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={blurUnreadComics}
                disabled={!isAntiSpoilerEnabled || blurLoading}
                onChange={(e) => handleToggleBlurUnreadComics(e.target.checked)}
                style={{ accentColor: 'var(--accent-primary)', cursor: !isAntiSpoilerEnabled || blurLoading ? 'not-allowed' : 'pointer', margin: 0 }}
              />
              <span>{isEs ? 'Números de cómics' : 'Comic issues'}</span>
            </label>
          </div>
        </div>

        {/* Section 4.5: Import Library */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
              <Upload size={20} color="var(--accent-primary)" />
              {isEs ? 'Importar biblioteca' : 'Import Library'}
            </h2>
            <span
              style={{
                fontSize: '0.78rem',
                fontWeight: 600,
                padding: '0.25rem 0.65rem',
                borderRadius: '12px',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#10b981',
                border: '1px solid rgba(16, 185, 129, 0.3)',
              }}
            >
              {isEs ? 'Gratis' : 'Free'}
            </span>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0 0 1rem', lineHeight: 1.5 }}>
            {isEs
              ? 'Migra tu historial y calificaciones desde otras plataformas en segundos.'
              : 'Migrate your history and ratings from other platforms in seconds.'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '1.15rem' }}>
            {['TV Time', 'Trakt', 'Letterboxd', 'IMDb', 'MyAnimeList', 'AniList', 'Goodreads', 'CSV / JSON / XML / ZIP'].map((label) => (
              <span
                key={label}
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  padding: '0.24rem 0.6rem',
                  borderRadius: '8px',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                }}
              >
                {label}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => navigate('/import')}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              padding: '0.78rem 1.25rem',
              borderRadius: '10px',
              fontSize: '0.92rem',
              fontWeight: 700,
              background: 'var(--accent-primary)',
              color: 'var(--accent-text, #0f172a)',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <Upload size={16} /> {isEs ? 'Importar datos' : 'Import data'}
          </button>
        </div>

        {/* Section 5: Membership & Subscription Management */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.45rem' }}>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0, color: 'var(--text-primary)', lineHeight: 1.25 }}>
                  <Crown size={20} color="#f59e0b" />
                  {(() => {
                    if (!user?.is_pro && !user?.is_admin && !user?.is_vip) {
                      return isEs ? 'Membresía Pathd' : 'Pathd Membership';
                    }
                    const tier = getUserPlanTier(user);
                    if (tier === 'streaming') return isEs ? 'Membresía Pack de Streaming' : 'Streaming Pack Membership';
                    if (tier === 'reading') return isEs ? 'Membresía Pack de Lectura' : 'Reading Pack Membership';
                    if (user?.billing_cycle === 'annual') return isEs ? 'Membresía Pathd Premium Anual' : 'Annual Pathd Premium Membership';
                    return isEs ? 'Membresía Pathd Premium' : 'Pathd Premium Membership';
                  })()}
                </h2>
                {user?.is_admin ? (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      background: 'rgba(239, 68, 68, 0.15)',
                      color: '#ef4444',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      fontWeight: 700
                    }}
                  >
                    {isEs ? 'Acceso Administrador' : 'Administrator Access'}
                  </span>
                ) : user?.is_vip ? (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      background: 'rgba(168, 85, 247, 0.15)',
                      color: '#a855f7',
                      border: '1px solid rgba(168, 85, 247, 0.3)',
                      fontWeight: 700
                    }}
                  >
                    {isEs ? 'Invitado VIP' : 'VIP Guest'}
                  </span>
                ) : user?.has_active_subscription ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '6px',
                        background: 'rgba(16, 185, 129, 0.15)',
                        color: '#10b981',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        fontWeight: 600
                      }}
                    >
                      {isEs ? 'Activa' : 'Active'}
                    </span>
                    {user?.pro_expires_at && (
                      <span
                        style={{
                          fontSize: '0.75rem',
                          padding: '0.2rem 0.55rem',
                          borderRadius: '6px',
                          background: 'rgba(255, 255, 255, 0.05)',
                          color: 'var(--text-secondary)',
                          border: '1px solid var(--border-color)',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem'
                        }}
                      >
                        <Clock size={12} />
                        {isEs
                          ? `Renueva: ${new Date(user.pro_expires_at).toLocaleDateString()}`
                          : `Renews: ${new Date(user.pro_expires_at).toLocaleDateString()}`}
                      </span>
                    )}
                  </div>
                ) : (user?.is_pro && user?.is_pro_cancelled) ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '6px',
                        background: 'rgba(239, 68, 68, 0.15)',
                        color: '#ef4444',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        fontWeight: 600
                      }}
                    >
                      {isEs ? 'Renovación cancelada' : 'Renewal Cancelled'}
                    </span>
                    {user?.pro_expires_at && (
                      <span
                        style={{
                          fontSize: '0.75rem',
                          padding: '0.2rem 0.55rem',
                          borderRadius: '6px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          color: '#f87171',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem'
                        }}
                      >
                        <Clock size={12} />
                        {isEs
                          ? `Acceso hasta: ${new Date(user.pro_expires_at).toLocaleDateString()}`
                          : `Access until: ${new Date(user.pro_expires_at).toLocaleDateString()}`}
                      </span>
                    )}
                  </div>
                ) : user?.is_pro ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '6px',
                        background: 'rgba(245, 158, 11, 0.15)',
                        color: '#f59e0b',
                        border: '1px solid rgba(245, 158, 11, 0.3)',
                        fontWeight: 600
                      }}
                    >
                      {isEs ? 'Acceso de regalo' : 'Gifted Access'}
                    </span>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '6px',
                        background: 'rgba(245, 158, 11, 0.08)',
                        color: '#f59e0b',
                        border: '1px solid rgba(245, 158, 11, 0.25)',
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      <Clock size={12} />
                      {user?.pro_expires_at
                        ? `${formatGiftTimeRemaining(user.pro_expires_at)} · ${new Date(user.pro_expires_at).toLocaleDateString()}`
                        : (isEs ? 'Sin vencimiento' : 'No expiration')}
                    </span>
                  </div>
                ) : (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      background: 'rgba(148, 163, 184, 0.15)',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--border-color)',
                      fontWeight: 600
                    }}
                  >
                    {isEs ? 'Plan Gratuito' : 'Free Plan'}
                  </span>
                )}
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: '0.6rem 0 0', lineHeight: 1.45 }}>
                {user?.is_admin
                  ? (isEs
                    ? 'Tienes acceso vitalicio e ilimitado a todas las funcionalidades y beneficios de Pathd Premium como Administrador de la plataforma.'
                    : 'You have lifetime unlimited access to all Pathd Premium features and benefits as a platform Administrator.')
                  : user?.is_vip
                  ? (isEs
                    ? 'Tienes acceso exclusivo e ilimitado a todas las funciones Premium de Pathd como invitado de honor.'
                    : 'You have exclusive unlimited access to all Pathd Premium features as an honored guest.')
                  : user?.has_active_subscription
                  ? (() => {
                    const tier = getUserPlanTier(user);
                    const planName = tier === 'streaming'
                      ? (isEs ? 'Pack de Streaming' : 'Streaming Pack')
                      : tier === 'reading'
                        ? (isEs ? 'Pack de Lectura' : 'Reading Pack')
                        : (isEs ? 'Pack Premium' : 'Premium Pack');
                    const dateStr = user?.pro_expires_at ? new Date(user.pro_expires_at).toLocaleDateString() : (isEs ? 'el próximo ciclo de facturación' : 'the next billing cycle');
                    return isEs
                      ? `Tu suscripción a ${planName} está activa. Tu próximo cobro automático está programado para el ${dateStr}. Puedes cambiar de plan o cancelar la renovación automática en cualquier momento.`
                      : `Your ${planName} subscription is active. Your next auto-charge is scheduled for ${dateStr}. You can change your plan or cancel auto-renewal at any time.`;
                  })()
                  : (user?.is_pro && user?.is_pro_cancelled)
                  ? (isEs
                    ? `La renovación automática está desactivada. Mantienes todos tus beneficios Premium hasta el ${user?.pro_expires_at ? new Date(user.pro_expires_at).toLocaleDateString() : 'final de tu período'} y luego pasarás al plan Gratuito sin cobros adicionales.`
                    : `Auto-renewal is turned off. You retain all Premium benefits until ${user?.pro_expires_at ? new Date(user.pro_expires_at).toLocaleDateString() : 'the end of your period'}, after which your account transitions to the Free plan with no further charges.`)
                  : user?.is_pro
                  ? (user?.pro_expires_at
                    ? (isEs
                      ? `Tienes acceso de regalo activo (${formatGiftTimeRemaining(user.pro_expires_at)}, hasta el ${new Date(user.pro_expires_at).toLocaleDateString()}). Puedes activar tu suscripción ahora y el primer cobro se realizará recién al vencer el regalo.`
                      : `You have gifted access active (${formatGiftTimeRemaining(user.pro_expires_at)}, until ${new Date(user.pro_expires_at).toLocaleDateString()}). You can subscribe now and your first billing will occur only after the gift expires.`)
                    : (isEs
                      ? 'Tienes acceso de regalo activo sin fecha de vencimiento.'
                      : 'You have gifted access active with no expiration date.'))
                  : (isEs
                    ? 'Activa Pathd Premium ($3.99/mes o $29.99/año con prueba gratis de 7 días) para desbloquear hasta 10 favoritos por categoría, personalización, estadísticas avanzadas, anti-spoiler e historial en las 7 categorías.'
                    : 'Activate Pathd Premium ($3.99/mo or $29.99/yr with a 7-day free trial) to unlock up to 10 favorites per category, customization, advanced statistics, anti-spoiler blur, and full history across all 7 categories.')}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', alignItems: 'stretch' }}>
              {(user?.has_active_subscription || (user?.is_pro && user?.is_pro_cancelled && liveSubStatus?.has_subscription)) && !user?.is_admin && !user?.is_vip && (
                <>
                  {user?.is_pro_cancelled && (
                    <button
                      type="button"
                      disabled={reactivateLoading}
                      onClick={handleReactivateSubscription}
                      className="btn-primary"
                      style={{
                        background: 'var(--accent-primary)',
                        border: 'none',
                        color: 'var(--accent-text, #0f172a)',
                        fontSize: '0.85rem',
                        padding: '0.55rem 1.1rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem',
                        cursor: 'pointer'
                      }}
                    >
                      <RotateCcw size={14} />
                      {reactivateLoading
                        ? (isEs ? 'Reactivando...' : 'Reactivating...')
                        : (isEs ? 'Reactivar renovación' : 'Reactivate Auto-Renewal')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowProModal(true)}
                    className="btn-secondary"
                    style={{ fontSize: '0.85rem', padding: '0.55rem 1.1rem' }}
                  >
                    {isEs ? 'Cambiar de plan' : 'Change Plan'}
                  </button>
                  <button
                    type="button"
                    disabled={paymentMethodLoading}
                    onClick={handleUpdatePaymentMethod}
                    className="btn-secondary"
                    style={{ fontSize: '0.85rem', padding: '0.55rem 1.1rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                  >
                    <CreditCard size={14} />
                    {paymentMethodLoading
                      ? (isEs ? 'Abriendo...' : 'Opening...')
                      : (isEs ? 'Método de pago' : 'Payment Method')}
                  </button>
                  <button
                    type="button"
                    disabled={portalLoading}
                    onClick={handleOpenBillingPortal}
                    className="btn-secondary"
                    style={{ fontSize: '0.85rem', padding: '0.55rem 1.1rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                  >
                    <ExternalLink size={14} />
                    {portalLoading
                      ? (isEs ? 'Abriendo...' : 'Opening...')
                      : (isEs ? 'Facturas y pagos' : 'Invoices & Billing')}
                  </button>
                  {!user?.is_pro_cancelled && (
                    <button
                      type="button"
                      disabled={cancelSubLoading}
                      onClick={handleCancelSubscription}
                      className="btn-secondary"
                      style={{ color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.4)', fontSize: '0.85rem', padding: '0.55rem 1.1rem' }}
                    >
                      {cancelSubLoading ? (isEs ? 'Cancelando...' : 'Cancelling...') : (isEs ? 'Cancelar suscripción' : 'Cancel Subscription')}
                    </button>
                  )}
                </>
              )}

              {(!user?.is_pro || (!user?.has_active_subscription && Boolean(user?.pro_expires_at) && !(user?.is_pro_cancelled && liveSubStatus?.has_subscription) && !user?.is_admin && !user?.is_vip)) && (
                <button
                  type="button"
                  onClick={() => setShowProModal(true)}
                  style={{
                    background: 'var(--accent-primary)',
                    border: 'none',
                    borderRadius: '10px',
                    color: 'var(--accent-text, #0f172a)',
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    padding: '0.62rem 1.2rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    whiteSpace: 'nowrap',
                    boxShadow: '0 4px 14px rgba(245, 158, 11, 0.22)',
                    cursor: 'pointer',
                    transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 6px 18px rgba(245, 158, 11, 0.32)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 4px 14px rgba(245, 158, 11, 0.22)';
                  }}
                >
                  <Crown size={15} />
                  {user?.is_pro
                    ? (isEs ? 'Activar suscripción' : 'Activate subscription')
                    : (isEs ? 'Ver planes' : 'View plans')}
                </button>
              )}
            </div>
          </div>

          {/* Live Payment Issue Alert (past_due / on_hold) */}
          {(liveSubStatus?.status === 'past_due' || liveSubStatus?.status === 'on_hold') && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', background: 'rgba(239, 68, 68, 0.12)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.4)', padding: '0.8rem 1rem', borderRadius: 10, fontSize: '0.84rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 220px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>
                  {isEs
                    ? 'Hubo un problema al procesar el último cobro de tu suscripción. Actualiza tu método de pago para evitar interrupciones.'
                    : 'There was an issue processing your latest renewal payment. Update your payment method to avoid service interruption.'}
                </span>
              </div>
              <button
                type="button"
                disabled={paymentMethodLoading}
                onClick={handleUpdatePaymentMethod}
                className="btn-primary"
                style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem', flexShrink: 0 }}
              >
                {isEs ? 'Actualizar método de pago' : 'Update Payment Method'}
              </button>
            </div>
          )}

          {/* Scheduled Plan Change Banner */}
          {liveSubStatus?.scheduled_change && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', background: 'rgba(245, 158, 11, 0.1)', color: 'var(--text-primary)', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '0.8rem 1rem', borderRadius: 10, fontSize: '0.84rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 220px' }}>
                <Clock size={16} color="#f59e0b" style={{ flexShrink: 0 }} />
                <span>
                  {(() => {
                    const sc = liveSubStatus.scheduled_change!;
                    const targetLabel = sc.plan_tier === 'streaming'
                      ? (isEs ? 'Pack de Streaming' : 'Streaming Pack')
                      : sc.plan_tier === 'reading'
                        ? (isEs ? 'Pack de Lectura' : 'Reading Pack')
                        : sc.billing_cycle === 'annual'
                          ? (isEs ? 'Pack Premium Anual' : 'Annual Premium Pack')
                          : (isEs ? 'Pack Premium Mensual' : 'Monthly Premium Pack');
                    const effDate = sc.effective_at || liveSubStatus.next_billing_date;
                    const dateStr = effDate ? new Date(effDate).toLocaleDateString() : (isEs ? 'la próxima renovación' : 'next renewal');
                    return isEs
                      ? `Tienes un cambio programado a ${targetLabel} para el ${dateStr}. Mantienes tu plan actual hasta entonces.`
                      : `You have a scheduled change to ${targetLabel} on ${dateStr}. You keep your current plan until then.`;
                  })()}
                </span>
              </div>
              <button
                type="button"
                disabled={cancelScheduledLoading}
                onClick={handleCancelScheduledPlanChange}
                className="btn-secondary"
                style={{ fontSize: '0.78rem', padding: '0.38rem 0.8rem', flexShrink: 0 }}
              >
                {cancelScheduledLoading
                  ? (isEs ? 'Cancelando...' : 'Cancelling...')
                  : (isEs ? 'Cancelar cambio' : 'Cancel Change')}
              </button>
            </div>
          )}

          {/* Recurring Billing Summary */}
          {liveSubStatus?.has_subscription && !user?.is_pro_cancelled && liveSubStatus.recurring_pre_tax_amount != null && liveSubStatus.next_billing_date && (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CreditCard size={13} />
              <span>
                {isEs
                  ? `Próxima renovación: $${(liveSubStatus.recurring_pre_tax_amount / 100).toFixed(2)} ${liveSubStatus.currency || 'USD'} el ${new Date(liveSubStatus.next_billing_date).toLocaleDateString()}`
                  : `Next renewal: $${(liveSubStatus.recurring_pre_tax_amount / 100).toFixed(2)} ${liveSubStatus.currency || 'USD'} on ${new Date(liveSubStatus.next_billing_date).toLocaleDateString()}`}
              </span>
            </div>
          )}

          {cancelSubMsg && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid #10b981', padding: '0.75rem 1rem', borderRadius: 10, fontSize: '0.85rem' }}>
              <CheckCircle size={16} />
              <span>{cancelSubMsg}</span>
            </div>
          )}

          {cancelSubError && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: '1px solid #ef4444', padding: '0.75rem 1rem', borderRadius: 10, fontSize: '0.85rem' }}>
              <AlertCircle size={16} />
              <span>{cancelSubError}</span>
            </div>
          )}
        </div>

        {/* Section 6: Account & Security (compact rows opening modals) */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0 0 0.35rem' }}>
            <Shield size={20} color="var(--accent-primary)" />
            {isEs ? 'Cuenta y seguridad' : 'Account & Security'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0 0 1.25rem' }}>
            {isEs
              ? 'Gestiona tu identificador público y el acceso a tu cuenta.'
              : 'Manage your public identifier and account access.'}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {/* Username Row */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setUsername(user?.username || '');
                openModal('edit_username');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setUsername(user?.username || '');
                  openModal('edit_username');
                }
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                flexWrap: 'wrap',
                padding: '0.95rem 1.1rem',
                borderRadius: '12px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                cursor: 'pointer',
                transition: 'border-color 0.2s ease, transform 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--accent-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                <User size={18} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {isEs ? 'Nombre de usuario' : 'Username'}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    @{user?.username}
                  </div>
                </div>
              </div>
              <span
                className="btn-secondary"
                style={{ padding: '0.48rem 1rem', fontSize: '0.84rem', borderRadius: '8px', flexShrink: 0, pointerEvents: 'none' }}
              >
                {isEs ? 'Editar' : 'Edit'}
              </span>
            </div>

            {/* Password Row */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setCurrentPassword('');
                setNewPassword('');
                setConfirmPassword('');
                openModal('change_password');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setCurrentPassword('');
                  setNewPassword('');
                  setConfirmPassword('');
                  openModal('change_password');
                }
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                flexWrap: 'wrap',
                padding: '0.95rem 1.1rem',
                borderRadius: '12px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                cursor: 'pointer',
                transition: 'border-color 0.2s ease, transform 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--accent-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                <Lock size={18} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {isEs ? 'Contraseña' : 'Password'}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', letterSpacing: '0.12em' }}>
                    ••••••••
                  </div>
                </div>
              </div>
              <span
                className="btn-secondary"
                style={{ padding: '0.48rem 1rem', fontSize: '0.84rem', borderRadius: '8px', flexShrink: 0, pointerEvents: 'none' }}
              >
                {isEs ? 'Editar' : 'Edit'}
              </span>
            </div>
          </div>
        </div>

        {/* Section 8: Legal & Policies */}
        <div className="glass-card" style={{ padding: '2rem', borderRadius: '16px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0 0 0.35rem' }}>
            <FileText size={20} color="var(--accent-primary)" />
            {isEs ? 'Legal y términos' : 'Legal & Policies'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0 0 1.15rem' }}>
            {isEs ? 'Información sobre privacidad, términos de uso y APIs externas.' : 'Information regarding privacy, terms of use, and third-party APIs.'}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '0.75rem' }}>
            <button
              type="button"
              onClick={() => navigate('/privacy')}
              style={{
                padding: '0.9rem 1.05rem',
                borderRadius: '12px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'border-color 0.2s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--accent-primary)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border-color)'; }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
                <Shield size={17} color="var(--accent-primary)" />
                {isEs ? 'Política de privacidad' : 'Privacy Policy'}
              </span>
              <ExternalLink size={14} color="var(--text-muted)" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/terms')}
              style={{
                padding: '0.9rem 1.05rem',
                borderRadius: '12px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'border-color 0.2s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--accent-primary)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border-color)'; }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
                <FileText size={17} color="var(--accent-primary)" />
                {isEs ? 'Términos de servicio y APIs' : 'Terms of Service & APIs'}
              </span>
              <ExternalLink size={14} color="var(--text-muted)" />
            </button>
          </div>
        </div>

        {/* Section 9: Session (Log Out) */}
        <div
          className="glass-card"
          style={{
            padding: '1.6rem 2rem',
            borderRadius: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0 0 0.3rem' }}>
              <LogOut size={20} color="var(--accent-primary)" />
              {isEs ? 'Sesión' : 'Session'}
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: 0 }}>
              {isEs
                ? 'Finaliza tu sesión actual en este dispositivo de forma segura.'
                : 'Safely end your current session on this device.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openModal('logout')}
            className="btn-secondary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.62rem 1.2rem',
              borderRadius: '10px',
              fontSize: '0.88rem',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              flexShrink: 0,
              cursor: 'pointer'
            }}
          >
            <LogOut size={16} />
            {isEs ? 'Cerrar sesión' : 'Log Out'}
          </button>
        </div>

        {/* Section 10: Danger Zone (Delete Account) */}
        <div
          className="glass-card"
          style={{
            padding: '1.6rem 2rem',
            borderRadius: '16px',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            background: 'rgba(239, 68, 68, 0.03)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div style={{ flex: '1 1 280px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ef4444', marginBottom: '0.3rem' }}>
              <ShieldAlert size={20} />
              <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>
                {isEs ? 'Zona de peligro' : 'Danger Zone'}
              </h2>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
              {isEs
                ? 'Una vez eliminada tu cuenta, no hay vuelta atrás. Se borrarán irreversiblemente todas tus listas, progreso, comentarios y reseñas.'
                : 'Once you delete your account, there is no going back. All your lists, progress, comments, and reviews will be permanently deleted.'}
            </p>
          </div>
          <button
            onClick={() => {
              setDeleteConfirmText('');
              setDeleteError('');
              openModal('delete');
            }}
            style={{
              background: '#ef4444',
              color: '#fff',
              border: 'none',
              borderRadius: '10px',
              padding: '0.65rem 1.2rem',
              fontWeight: 600,
              fontSize: '0.88rem',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = '#dc2626'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = '#ef4444'; }}
          >
            <Trash2 size={16} /> {isEs ? 'Eliminar mi cuenta' : 'Delete my account'}
          </button>
        </div>
      </div>

      {/* Version Footer */}
      <div style={{ textAlign: 'center', padding: '2.5rem 0 1rem 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.5rem',
          background: 'var(--bg-secondary)',
          padding: '0.35rem 0.85rem',
          borderRadius: '9999px',
          border: '1px solid var(--border-color)',
          fontWeight: 600,
          color: 'var(--text-secondary)',
          marginBottom: '0.5rem'
        }}>
          <img src="/logo-transparent.svg" alt="Pathd" style={{ width: 16, height: 16 }} />
          Pathd v0.12.0
        </div>
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          {isEs ? 'Seguimiento multimedia y guías' : 'Media Tracker & Guides'}
        </p>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '1rem',
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              isBackdropMouseDownRef.current = true;
            }
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && isBackdropMouseDownRef.current) {
              isBackdropMouseDownRef.current = false;
              closeModal();
            }
          }}
        >
          <div
            className="modal-card"
            style={{
              width: '100%',
              maxWidth: '450px',
              padding: '2rem',
              borderRadius: '16px',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              boxShadow: '0 20px 40px rgba(0,0,0,0.6)',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={closeModal}
              style={{
                position: 'absolute',
                top: '1rem',
                right: '1rem',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              <X size={20} />
            </button>

            <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
              <div
                style={{
                  width: '50px',
                  height: '50px',
                  borderRadius: '50%',
                  background: 'rgba(239, 68, 68, 0.15)',
                  color: '#ef4444',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 1rem',
                }}
              >
                <Trash2 size={24} />
              </div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.5rem', color: '#ef4444' }}>
                {isEs ? '¿Estás absolutamente seguro?' : 'Are you absolutely sure?'}
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
                {isEs
                  ? `Esta acción no se puede deshacer. Escribe tu nombre de usuario "`
                  : `This action cannot be undone. Please type your username "`}
                <strong style={{ color: 'var(--text-primary)' }}>{user?.username}</strong>
                {isEs ? '" para confirmar la eliminación definitiva.' : '" to confirm permanent deletion.'}
              </p>
            </div>

            {deleteError && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.75rem',
                  borderRadius: '8px',
                  marginBottom: '1rem',
                  fontSize: '0.85rem',
                  background: 'rgba(239, 68, 68, 0.1)',
                  color: '#ef4444',
                  border: '1px solid rgba(239, 68, 68, 0.2)',
                }}
              >
                <AlertCircle size={16} />
                <span>{deleteError}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <input
                type="text"
                autoFocus
                className="input-field"
                placeholder={user?.username}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                style={{ width: '100%' }}
              />

              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={closeModal}
                  className="btn-secondary"
                  style={{ flex: 1 }}
                >
                  {isEs ? 'Cancelar' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  disabled={isDeleting || deleteConfirmText !== user?.username}
                  style={{
                    flex: 1,
                    background: '#ef4444',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '0.75rem',
                    fontWeight: 600,
                    cursor: deleteConfirmText === user?.username ? 'pointer' : 'not-allowed',
                    opacity: deleteConfirmText === user?.username ? 1 : 0.5,
                  }}
                >
                  {isDeleting ? (isEs ? 'Borrando...' : 'Deleting...') : isEs ? 'Eliminar cuenta' : 'Delete Account'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pro / Premium Modal */}
      {showProModal && (
        <ProModal onClose={() => setShowProModal(false)} />
      )}

      {/* Cancel Subscription Modal */}
      {showCancelSubModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000,
            padding: '1rem',
          }}
          onMouseDown={(e) => { isBackdropMouseDownRef.current = e.target === e.currentTarget; }}
          onMouseUp={(e) => {
            if (e.target === e.currentTarget && isBackdropMouseDownRef.current) closeModal();
            isBackdropMouseDownRef.current = false;
          }}
        >
          <div
            className="glass-card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '440px', padding: '1.5rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', gap: '1rem' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
                {isEs ? '¿Cancelar renovación automática?' : 'Cancel Auto-Renewal?'}
              </h3>
              <button type="button" onClick={closeModal} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {isEs
                ? 'No se te volverá a cobrar ningún cargo futuro y mantendrás el acceso completo a tu plan hasta que finalice el ciclo que ya pagaste.'
                : 'You will retain full access to your plan until the end of your current billing period, and you will not be charged again.'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                {isEs ? '¿Por qué decides cancelar? (opcional)' : 'Why are you cancelling? (optional)'}
              </label>
              <select
                className="input-field"
                value={cancellationFeedback}
                onChange={(e) => setCancellationFeedback(e.target.value)}
                style={{ fontSize: '0.85rem', padding: '0.55rem 0.75rem' }}
              >
                <option value="">{isEs ? 'Prefiero no decir' : 'Prefer not to say'}</option>
                <option value="too_expensive">{isEs ? 'Es demasiado caro' : 'Too expensive'}</option>
                <option value="missing_features">{isEs ? 'Faltan funciones que necesito' : 'Missing features'}</option>
                <option value="unused">{isEs ? 'No lo estoy usando lo suficiente' : 'Not using it enough'}</option>
                <option value="switched_service">{isEs ? 'Cambié a otro servicio' : 'Switched to another service'}</option>
                <option value="too_complex">{isEs ? 'Me resulta complejo de usar' : 'Too complex'}</option>
                <option value="other">{isEs ? 'Otro motivo' : 'Other'}</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
              <button type="button" onClick={closeModal} disabled={cancelSubLoading} className="btn-secondary" style={{ fontSize: '0.85rem', padding: '0.55rem 1rem' }}>
                {isEs ? 'Mantener plan' : 'Keep Plan'}
              </button>
              <button
                type="button"
                onClick={executeCancelSubscription}
                disabled={cancelSubLoading}
                className="btn-primary"
                style={{ background: '#ef4444', border: 'none', color: '#fff', fontSize: '0.85rem', padding: '0.55rem 1rem' }}
              >
                {cancelSubLoading
                  ? (isEs ? 'Cancelando...' : 'Cancelling...')
                  : (isEs ? 'Confirmar cancelación' : 'Confirm Cancellation')}
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsToast && (
        <div className="settings-floating-toast-wrap">
          <div
            style={{
              pointerEvents: 'auto',
              maxWidth: 'calc(100vw - 2rem)',
              width: 'max-content',
              display: 'flex',
              alignItems: 'center',
              gap: '0.65rem',
              padding: '0.75rem 1rem',
              borderRadius: '12px',
              background: settingsToast.type === 'error' ? 'rgba(24, 16, 18, 0.94)' : 'rgba(14, 24, 20, 0.94)',
              border: settingsToast.type === 'error' ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid rgba(16, 185, 129, 0.45)',
              color: settingsToast.type === 'error' ? '#f87171' : '#34d399',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
              backdropFilter: 'blur(12px)',
              fontSize: '0.88rem',
              fontWeight: 500,
              lineHeight: 1.35
            }}
          >
            {settingsToast.type === 'error' ? (
              <AlertCircle size={18} style={{ flexShrink: 0, color: '#ef4444' }} />
            ) : (
              <CheckCircle size={18} style={{ flexShrink: 0, color: '#10b981' }} />
            )}
            <span style={{ color: 'var(--text-primary, #f3f4f6)', maxWidth: '340px' }}>
              {settingsToast.text}
            </span>
          </div>
        </div>
      )}

      {/* Edit Username Modal */}
      {showEditUsernameModal && (
        <div
          className="confirm-modal-overlay"
          onClick={() => { if (!isUpdatingUsername) closeModal(); }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10040,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            className="glass-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '440px',
              padding: '1.5rem',
              borderRadius: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {isEs ? 'Editar nombre de usuario' : 'Edit username'}
              </h3>
              <p style={{ margin: '0.3rem 0 0', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                {isEs
                  ? 'Este es tu identificador público en tus guías, comentarios y perfil.'
                  : 'This is your public identifier across your guides, comments, and profile.'}
              </p>
            </div>

            <form onSubmit={handleUpdateUsername} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <input
                type="text"
                required
                autoFocus
                className="input-field"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={{ width: '100%' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isUpdatingUsername}
                  onClick={closeModal}
                  style={{ padding: '0.55rem 1rem', fontSize: '0.85rem', borderRadius: '8px' }}
                >
                  {isEs ? 'Cancelar' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingUsername || !username.trim() || username === user?.username}
                  className="btn-primary"
                  style={{ padding: '0.55rem 1.15rem', fontSize: '0.85rem', borderRadius: '8px' }}
                >
                  {isUpdatingUsername ? (isEs ? 'Guardando...' : 'Saving...') : (isEs ? 'Guardar' : 'Save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showChangePasswordModal && (
        <div
          className="confirm-modal-overlay"
          onClick={() => { if (!isUpdatingPassword) closeModal(); }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10040,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            className="glass-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '440px',
              padding: '1.5rem',
              borderRadius: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {isEs ? 'Cambiar contraseña' : 'Change password'}
            </h3>

            <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div>
                <label style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
                  {isEs ? 'Contraseña actual' : 'Current password'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showCurrentPass ? 'text' : 'password'}
                    required
                    className="input-field"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    style={{ width: '100%', paddingRight: '2.5rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPass(!showCurrentPass)}
                    style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: '0.25rem' }}
                    title={showCurrentPass ? t('authHidePassword') : t('authShowPassword')}
                  >
                    {showCurrentPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
                  {isEs ? 'Nueva contraseña' : 'New password'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    required
                    className="input-field"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ width: '100%', paddingRight: '2.5rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass(!showNewPass)}
                    style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: '0.25rem' }}
                    title={showNewPass ? t('authHidePassword') : t('authShowPassword')}
                  >
                    {showNewPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
                  {isEs ? 'Confirmar nueva contraseña' : 'Confirm new password'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showConfirmPass ? 'text' : 'password'}
                    required
                    className="input-field"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{ width: '100%', paddingRight: '2.5rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPass(!showConfirmPass)}
                    style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: '0.25rem' }}
                    title={showConfirmPass ? t('authHidePassword') : t('authShowPassword')}
                  >
                    {showConfirmPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isUpdatingPassword}
                  onClick={closeModal}
                  style={{ padding: '0.55rem 1rem', fontSize: '0.85rem', borderRadius: '8px' }}
                >
                  {isEs ? 'Cancelar' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingPassword || !currentPassword || !newPassword}
                  className="btn-primary"
                  style={{ padding: '0.55rem 1.15rem', fontSize: '0.85rem', borderRadius: '8px' }}
                >
                  {isUpdatingPassword ? (isEs ? 'Actualizando...' : 'Updating...') : (isEs ? 'Cambiar contraseña' : 'Update password')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      <ConfirmModal
        isOpen={showLogoutModal}
        title={isEs ? '¿Cerrar sesión?' : 'Log out?'}
        message={
          isEs
            ? '¿Estás seguro de que deseas cerrar tu sesión en esta cuenta?'
            : 'Are you sure you want to log out of your account?'
        }
        confirmText={isEs ? 'Cerrar sesión' : 'Log Out'}
        cancelText={isEs ? 'Cancelar' : 'Cancel'}
        type="danger"
        isLoading={isLoggingOut}
        onConfirm={handleConfirmLogout}
        onClose={closeModal}
      />
    </div>
  );
};

export default SettingsPage;
