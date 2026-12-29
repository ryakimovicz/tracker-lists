import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { apiClient } from '../api/client';
import { User, Mail, Lock, AlertCircle, CheckCircle, Eye, EyeOff } from 'lucide-react';
import { GoogleLogin, type CredentialResponse } from '@react-oauth/google';
import { GoogleUsernameModal } from '../components/GoogleUsernameModal';
import { AdBanner } from '../components/AdBanner';
import { useDocumentMeta } from '../hooks/useDocumentMeta';

export const Register: React.FC = () => {
  const { login, isAuthenticated } = useAuth();
  const { language, t } = useTranslation();
  const navigate = useNavigate();

  useDocumentMeta({
    title: language === 'es' ? 'Crear cuenta • Pathd' : 'Create account • Pathd',
    noindex: true,
    lang: language,
  });
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get('next') || '';
  const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';

  useEffect(() => {
    if (isAuthenticated) {
      navigate(safeNext, { replace: true });
    }
  }, [isAuthenticated, navigate, safeNext]);

  const [googleBtnWidth, setGoogleBtnWidth] = useState<string>('360');

  useEffect(() => {
    const updateWidth = () => {
      const available = Math.min(360, Math.max(220, window.innerWidth - 64));
      setGoogleBtnWidth(String(Math.floor(available)));
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
  const turnstileRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!turnstileSiteKey || isSuccess) return;
    const renderWidget = () => {
      const w = window as any;
      if (w.turnstile && turnstileRef.current && turnstileRef.current.childElementCount === 0) {
        w.turnstile.render(turnstileRef.current, {
          sitekey: turnstileSiteKey,
          theme: 'dark',
          callback: (tok: string) => setTurnstileToken(tok),
          'expired-callback': () => setTurnstileToken(''),
          'error-callback': () => setTurnstileToken(''),
        });
      }
    };
    const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
    if (existing) {
      renderWidget();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = renderWidget;
    document.head.appendChild(script);
  }, [turnstileSiteKey, isSuccess]);

  const getPasswordStrength = (pwd: string): { score: number; label: string; color: string } => {
    if (!pwd) return { score: 0, label: '', color: 'transparent' };
    let score = 0;
    if (pwd.length >= 8) score += 1;
    if (pwd.length >= 12) score += 1;
    if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
    if (/\d/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score += 1;
    if (score <= 1) return { score: 1, label: language === 'es' ? 'Débil' : 'Weak', color: '#ef4444' };
    if (score <= 2) return { score: 2, label: language === 'es' ? 'Media' : 'Medium', color: '#f59e0b' };
    return { score: 3, label: language === 'es' ? 'Fuerte' : 'Strong', color: '#10b981' };
  };
  const passwordStrength = getPasswordStrength(password);

  // Google modal state
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleSuggestedUser, setGoogleSuggestedUser] = useState('');
  const [pendingGoogleToken, setPendingGoogleToken] = useState('');
  const [googleModalError, setGoogleModalError] = useState('');

  const handleGoogleSuccess = async (credentialResponse: CredentialResponse) => {
    if (!credentialResponse.credential) {
      setErrorMsg(t('errRegistrationFailed'));
      return;
    }
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const response = await apiClient.post('/auth/google', {
        id_token: credentialResponse.credential
      });

      if (response.data.needs_username) {
        // Needs username prompt
        setPendingGoogleToken(credentialResponse.credential);
        setGoogleEmail(response.data.email || '');
        setGoogleSuggestedUser(response.data.suggested_username || '');
        setShowGoogleModal(true);
        return;
      }

      const { access_token } = response.data;
      await login(access_token);
      navigate(safeNext);
    } catch (err: any) {
      console.error('Google register error:', err);
      setErrorMsg(err.response?.data?.detail || t('errRegistrationFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleUsernameConfirm = async (chosenUsername: string) => {
    setIsSubmitting(true);
    setGoogleModalError('');
    try {
      const response = await apiClient.post('/auth/google', {
        id_token: pendingGoogleToken,
        username: chosenUsername
      });
      const { access_token } = response.data;
      setShowGoogleModal(false);
      await login(access_token);
      navigate(safeNext);
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      if (detail === 'Username already registered') {
        setGoogleModalError(t('errUsernameTaken'));
      } else {
        setGoogleModalError(detail || t('errRegistrationFailed'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !email || !password || !confirmPassword) return;

    const cleanUsername = username.trim();
    if (cleanUsername.length < 3 || cleanUsername.length > 30) {
      setErrorMsg(language === 'es' ? 'El nombre de usuario debe tener entre 3 y 30 caracteres.' : 'Username must be between 3 and 30 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
      setErrorMsg(language === 'es' ? 'El usuario solo puede contener letras, números y guiones bajos (_).' : 'Username can only contain letters, numbers and underscores (_).');
      return;
    }
    if (password.length < 8) {
      setErrorMsg(language === 'es' ? 'La contraseña debe tener al menos 8 caracteres.' : 'Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg(t('errPasswordsNotMatch'));
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setErrorMsg(language === 'es' ? 'Por favor completa la verificación de seguridad.' : 'Please complete the security check.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');


    try {
      await apiClient.post('/auth/register', {
        username: cleanUsername,
        email,
        password,
        ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
      });
      setIsSuccess(true);
    } catch (err: any) {
      const backendDetail = err.response?.data?.detail;
      if (backendDetail === 'Username already registered') {
        setErrorMsg(t('errUsernameTaken'));
      } else if (backendDetail === 'GOOGLE_ACCOUNT_EXISTS') {
        setErrorMsg(t('errGoogleAccountExists'));
      } else if (backendDetail === 'Email already registered') {
        setErrorMsg(t('errEmailTaken'));
      } else if (backendDetail === 'BOT_CHECK_FAILED') {
        setErrorMsg(language === 'es' ? 'Falló la verificación anti-bot. Inténtalo de nuevo.' : 'Bot verification failed. Please try again.');
      } else {
        setErrorMsg(t('errRegistrationFailed'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-card">
      {isSuccess ? (
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '1.25rem', alignItems: 'center' }}>
          <div style={{
            width: 72,
            height: 72,
            borderRadius: '50%',
            background: 'rgba(124, 58, 237, 0.15)',
            border: '2px solid var(--accent-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Mail size={38} color="var(--accent-primary)" />
          </div>
          <h2 style={{ margin: 0 }}>
            {language === 'es' ? '¡Revisa tu correo electrónico!' : 'Check your email!'}
          </h2>
          <p style={{ color: 'var(--text-secondary)', margin: 0, fontSize: '0.95rem', lineHeight: '1.5' }}>
            {language === 'es' 
              ? `Hemos enviado un enlace de confirmación a ` 
              : `We sent a confirmation link to `}
            <strong style={{ color: 'var(--text-primary)' }}>{email}</strong>.
            <br />
            {language === 'es'
              ? 'Por favor haz clic en el enlace para activar tu cuenta antes de iniciar sesión.'
              : 'Please click the link to activate your account before logging in.'}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%', marginTop: '0.5rem' }}>
            <Link to="/login" className="btn-primary" style={{ width: '100%', textDecoration: 'none' }}>
              {t('navLogin')}
            </Link>
            <Link to="/" className="btn-secondary" style={{ width: '100%', textDecoration: 'none' }}>
              {language === 'es' ? 'Volver al Inicio' : 'Back to Home'}
            </Link>
          </div>
        </div>
      ) : (

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ textAlign: 'center', marginBottom: '0.25rem' }}>
            <Link to="/" title={language === 'es' ? 'Ir al Inicio' : 'Go to Home'} style={{ display: 'inline-block', textDecoration: 'none' }}>
              <img
                src="/logo-transparent.svg"
                alt="Pathd"
                style={{ width: '48px', height: '48px', filter: 'drop-shadow(0 4px 14px rgba(245, 158, 11, 0.3))' }}
              />
            </Link>
          </div>

          <h2 style={{ textAlign: 'center', margin: 0 }}>{t('authRegisterButton')}</h2>

          {errorMsg && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '0.75rem', borderRadius: 8, fontSize: '0.9rem' }}>
              <AlertCircle size={18} />
              <span>{errorMsg}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label htmlFor="register-username" style={{ fontSize: '0.9rem', fontWeight: 500 }}>{t('authUsername')}</label>
            <div style={{ position: 'relative' }}>
              <input
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                className="input-field"
                placeholder={t('authUsernamePlaceholder')}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={{ paddingLeft: '2.5rem', width: '100%', boxSizing: 'border-box' }}
              />
              <User size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)' }} />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label htmlFor="register-email" style={{ fontSize: '0.9rem', fontWeight: 500 }}>{t('authEmail')}</label>
            <div style={{ position: 'relative' }}>
              <input
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                className="input-field"
                placeholder={t('authEmailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ paddingLeft: '2.5rem', width: '100%', boxSizing: 'border-box' }}
              />
              <Mail size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)' }} />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label htmlFor="register-password" style={{ fontSize: '0.9rem', fontWeight: 500 }}>{t('authPassword')}</label>
            <div style={{ position: 'relative' }}>
              <input
                id="register-password"
                name="new-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                className="input-field"
                placeholder={t('authPasswordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ paddingLeft: '2.5rem', paddingRight: '2.5rem', width: '100%', boxSizing: 'border-box' }}
              />
              <Lock size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)' }} />
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setShowPassword((prev) => !prev);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setShowPassword((prev) => !prev);
                  }
                }}
                style={{
                  position: 'absolute',
                  right: '0.35rem',
                  top: 0,
                  bottom: 0,
                  margin: 'auto 0',
                  width: '36px',
                  height: '36px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                  touchAction: 'manipulation',
                }}
                title={showPassword ? t('authHidePassword') : t('authShowPassword')}
                aria-label={showPassword ? t('authHidePassword') : t('authShowPassword')}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {password.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.15rem' }}>
                <div style={{ flex: 1, height: '4px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${(passwordStrength.score / 3) * 100}%`,
                      height: '100%',
                      background: passwordStrength.color,
                      transition: 'width 0.2s ease, background 0.2s ease',
                    }}
                  />
                </div>
                <span style={{ fontSize: '0.72rem', color: passwordStrength.color, fontWeight: 600 }}>
                  {passwordStrength.label}
                </span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label htmlFor="register-confirm-password" style={{ fontSize: '0.9rem', fontWeight: 500 }}>{t('authConfirmPassword')}</label>
            <div style={{ position: 'relative' }}>
              <input
                id="register-confirm-password"
                name="confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                className="input-field"
                placeholder={language === 'es' ? 'repite tu contraseña' : 'confirm your password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={{ paddingLeft: '2.5rem', paddingRight: '2.5rem', width: '100%', boxSizing: 'border-box' }}
              />
              <Lock size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)' }} />
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setShowConfirmPassword((prev) => !prev);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setShowConfirmPassword((prev) => !prev);
                  }
                }}
                style={{
                  position: 'absolute',
                  right: '0.35rem',
                  top: 0,
                  bottom: 0,
                  margin: 'auto 0',
                  width: '36px',
                  height: '36px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                  touchAction: 'manipulation',
                }}
                title={showConfirmPassword ? t('authHidePassword') : t('authShowPassword')}
                aria-label={showConfirmPassword ? t('authHidePassword') : t('authShowPassword')}
              >
                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {turnstileSiteKey && (
            <div ref={turnstileRef} style={{ display: 'flex', justifyContent: 'center', marginTop: '0.25rem' }} />
          )}

          <button type="submit" disabled={isSubmitting} className="btn-primary" style={{ width: '100%', marginTop: '0.5rem' }}>
            {isSubmitting ? t('authRegistering') : t('authRegisterButton')}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', margin: '0.5rem 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }}></div>
            <span>{t('authOr')}</span>
            <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }}></div>
          </div>

          <div className="google-btn-wrapper">
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => setErrorMsg(t('errRegistrationFailed'))}
              theme="filled_black"
              shape="pill"
              text="signup_with"
              size="large"
              width={googleBtnWidth}
            />
          </div>

          <p style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.75rem', lineHeight: 1.4 }}>
            {language === 'es' ? 'Al registrarte, aceptas nuestros ' : 'By creating an account, you agree to our '}
            <Link to="/terms" style={{ color: 'var(--accent-primary)', textDecoration: 'none' }}>
              {language === 'es' ? 'Términos' : 'Terms'}
            </Link>
            {language === 'es' ? ' y ' : ' and '}
            <Link to="/privacy" style={{ color: 'var(--accent-primary)', textDecoration: 'none' }}>
              {language === 'es' ? 'Privacidad' : 'Privacy'}
            </Link>.
          </p>

          <p style={{ textAlign: 'center', fontSize: '0.9rem', marginTop: '1rem', color: 'var(--text-secondary)' }}>
            {t('authHaveAccount')}{' '}
            <Link to="/login" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
              {t('navLogin')}
            </Link>
          </p>
        </form>
      )}

      <GoogleUsernameModal
        isOpen={showGoogleModal}
        email={googleEmail}
        initialUsername={googleSuggestedUser}
        isLoading={isSubmitting}
        errorMessage={googleModalError}
        onConfirm={handleGoogleUsernameConfirm}
        onClose={() => {
          setShowGoogleModal(false);
          setPendingGoogleToken('');
        }}
      />
    </div>
  );
};
export default Register;


