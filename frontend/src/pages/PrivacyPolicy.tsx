import React, { useEffect } from 'react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { Shield, Lock, Eye, Database, Mail, X, Ban } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { CopyEmailButton } from '../components/CopyEmailButton';
import { useDocumentMeta } from '../hooks/useDocumentMeta';

interface PrivacyPolicyProps {
  onClose?: () => void;
  isModal?: boolean;
}

export const PrivacyPolicy: React.FC<PrivacyPolicyProps> = ({ onClose, isModal }) => {
  const { language } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const isSuspended = Boolean(user?.is_suspended);
  const isEs = language === 'es';

  useDocumentMeta(!isModal ? {
    title: isEs ? 'Política de privacidad • Pathd' : 'Privacy Policy • Pathd',
    description: isEs
      ? 'Conoce cómo Pathd protege tus datos, tu perfil privado y tus preferencias.'
      : 'Learn how Pathd protects your data, private profile, and preferences.',
    canonical: 'https://pathd.net/privacy',
    lang: language,
  } : {});

  useEffect(() => {
    if (isModal || !location.hash) return;
    const targetId = location.hash.slice(1);
    const frameId = requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    return () => cancelAnimationFrame(frameId);
  }, [location.hash, location.key, isModal]);

  return (
    <div style={{ maxWidth: '800px', margin: isModal ? '0 auto' : '2rem auto', padding: isModal ? '0.5rem' : '1rem 1.5rem', lineHeight: 1.7 }}>
      {isSuspended && !isModal && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: 12,
          padding: '0.75rem 1rem',
          marginBottom: '1.25rem',
          color: '#ef4444',
          fontSize: '0.88rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Ban size={16} />
            <span>{isEs ? 'Tu cuenta se encuentra actualmente suspendida.' : 'Your account is currently suspended.'}</span>
          </div>
          <Link
            to="/suspended"
            style={{
              color: '#ef4444',
              fontWeight: 600,
              textDecoration: 'underline',
              fontSize: '0.85rem'
            }}
          >
            {isEs ? 'Ver estado de suspensión' : 'View suspension status'}
          </Link>
        </div>
      )}

      <div className={isModal ? 'modal-card' : 'glass-card'} style={{ padding: '2.5rem', borderRadius: '16px', position: 'relative' }}>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{
              position: 'absolute',
              top: '1.5rem',
              right: '1.5rem',
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              padding: '0.4rem',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s ease'
            }}
            title={isEs ? 'Cerrar' : 'Close'}
            aria-label={isEs ? 'Cerrar' : 'Close'}
          >
            <X size={20} />
          </button>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
          <Shield size={32} color="var(--accent-primary)" />
          <h1 style={{ margin: 0, fontSize: '2rem', fontWeight: 700 }}>
            {isEs ? 'Política de Privacidad' : 'Privacy Policy'}
          </h1>
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '2rem' }}>
          {isEs ? 'Última actualización: 16 de diciembre de 2026' : 'Last updated: December 16, 2026'}
        </p>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Eye size={20} /> {isEs ? '1. Información que recopilamos' : '1. Information We Collect'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Cuando utilizas Pathd, recopilamos la información mínima necesaria para brindarte el servicio:'
              : 'When you use Pathd, we collect the minimal necessary information to provide you with the service:'}
          </p>
          <ul style={{ color: 'var(--text-secondary)', paddingLeft: '1.5rem' }}>
            <li><strong>{isEs ? 'Datos de Cuenta:' : 'Account Data:'}</strong> {isEs ? 'Tu correo electrónico, nombre de usuario y contraseña hasheada de forma segura.' : 'Your email address, username, and securely hashed password.'}</li>
            <li><strong>{isEs ? 'Autenticación con Google:' : 'Google Sign-In:'}</strong> {isEs ? 'Si inicias sesión con Google, recibimos tu nombre, correo electrónico y foto de perfil pública para autenticarte.' : 'If you sign in using Google, we receive your name, email address, and public profile picture to authenticate you.'}</li>
            <li><strong>{isEs ? 'Contenido de Usuario:' : 'User Content:'}</strong> {isEs ? 'Listas de seguimiento, guías creadas, extensiones de guías, notas, progreso de lectura/visionado, historial de reconsumo, reseñas y comentarios.' : 'Tracking lists, created guides, guide extensions, notes, reading/watching progress, re-consumption history, reviews, and comments.'}</li>
            <li><strong>{isEs ? 'Importación de Biblioteca:' : 'Library Imports:'}</strong> {isEs ? 'Si utilizas la herramienta de importación (CSV, XML, JSON o ZIP), los archivos se procesan únicamente en memoria para agregar tus obras a tu biblioteca y no se conservan como archivos originales en nuestros servidores.' : 'If you use the import tool (CSV, XML, JSON, or ZIP), uploaded files are processed strictly to add matching works to your library and are not retained as raw files on our servers.'}</li>
          </ul>
        </section>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Database size={20} /> {isEs ? '2. Cómo usamos tu información' : '2. How We Use Your Information'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Utilizamos tus datos única y exclusivamente para:'
              : 'We use your data strictly and solely to:'}
          </p>
          <ul style={{ color: 'var(--text-secondary)', paddingLeft: '1.5rem' }}>
            <li>{isEs ? 'Permitirte organizar tu progreso y sincronizar tus listas en todos tus dispositivos.' : 'Allow you to organize your progress and sync your lists across all your devices.'}</li>
            <li>{isEs ? 'Generar tus estadísticas de perfil (totales, tiempo visto, volumen de lectura, calificaciones, actividad mensual y preferencias de géneros/creadores) exclusivamente a partir de tu propio historial en Pathd. Estas estadísticas son visibles para otros usuarios cuando tu perfil es público y quedan restringidas si activas el perfil privado.' : 'Generate your profile statistics (totals, watch time, reading volume, ratings, monthly activity, and genre/creator preferences) strictly from your own tracking history on Pathd. These statistics are visible to other users when your profile is public and restricted when you enable a private profile.'}</li>
            <li>{isEs ? 'Gestionar la seguridad de tu sesión mediante cookies y tokens encriptados.' : 'Manage your session security via encrypted tokens and cookies.'}</li>
            <li>{isEs ? 'Nunca vendemos, alquilamos ni compartimos tu información personal con anunciantes o terceros.' : 'We never sell, rent, or share your personal information with advertisers or third parties.'}</li>
          </ul>
        </section>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Lock size={20} /> {isEs ? '3. Procesamiento de Pagos y Suscripciones' : '3. Payment Processing & Subscriptions'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Los pagos y suscripciones de Pathd Premium son gestionados de forma segura por nuestro Merchant of Record, Dodo Payments (dodopayments.com). Pathd nunca almacena, procesa ni tiene acceso a tus números completos de tarjeta de crédito o información bancaria confidencial. Las suscripciones se renuevan automáticamente de forma mensual o anual según el ciclo elegido y pueden cancelarse en cualquier momento desde tu panel de usuario.'
              : 'Payments and subscriptions for Pathd Premium are securely handled by our Merchant of Record, Dodo Payments (dodopayments.com). Pathd never stores, processes, or has access to your full credit card numbers or sensitive banking details. Subscriptions renew automatically on a monthly or annual basis depending on the selected cycle and can be cancelled at any time from your account settings.'}
          </p>
        </section>

        <section id="cookies" style={{ marginBottom: '2rem', scrollMarginTop: '5.5rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Database size={20} /> {isEs ? '4. Cookies y Almacenamiento Local' : '4. Cookies & Local Storage'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Pathd utiliza almacenamiento esencial y cookies estrictamente necesarias para el correcto funcionamiento del servicio:'
              : 'Pathd uses essential storage and strictly necessary cookies to ensure proper operation of the service:'}
          </p>
          <ul style={{ color: 'var(--text-secondary)', paddingLeft: '1.5rem', marginTop: '0.5rem' }}>
            <li>
              <strong>{isEs ? 'Cookies de Sesión:' : 'Session Cookies:'}</strong> {isEs
                ? 'Cookies HttpOnly seguras para gestionar tu token de actualización (refresh token) y mantener tu sesión autenticada de forma protegida.'
                : 'Secure HttpOnly cookies to manage your refresh token and keep your session authenticated safely.'}
            </li>
            <li>
              <strong>{isEs ? 'Preferencias Locales:' : 'Local Preferences:'}</strong> {isEs
                ? 'Almacenamiento local (localStorage) para recordar tu tema visual (claro/oscuro), idioma preferido y opciones de filtrado en tu navegador.'
                : 'Local browser storage (localStorage) to remember your display theme (light/dark), language preference, and filtering options.'}
            </li>
            <li>
              <strong>{isEs ? 'Sin Cookies Publicitarias ni Rastreadores:' : 'No Advertising Cookies or Trackers:'}</strong> {isEs
                ? 'No utilizamos cookies de seguimiento publicitario, píxeles de remarketing ni redes de anuncios de terceros.'
                : 'We do not use advertising tracking cookies, remarketing pixels, or third-party ad networks.'}
            </li>
          </ul>

          <div className="plan-comparison-desktop" style={{ overflowX: 'auto', marginTop: '1.25rem', marginBottom: '1.25rem' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--border-color)', textAlign: 'left' }}>
                  <th style={{ padding: '0.6rem 0.75rem', color: 'var(--text-primary)' }}>{isEs ? 'Elemento' : 'Item'}</th>
                  <th style={{ padding: '0.6rem 0.75rem', color: 'var(--text-primary)' }}>{isEs ? 'Tipo' : 'Type'}</th>
                  <th style={{ padding: '0.6rem 0.75rem', color: 'var(--text-primary)' }}>{isEs ? 'Clave / Nombre' : 'Key / Name'}</th>
                  <th style={{ padding: '0.6rem 0.75rem', color: 'var(--text-primary)' }}>{isEs ? 'Propósito' : 'Purpose'}</th>
                  <th style={{ padding: '0.6rem 0.75rem', color: 'var(--text-primary)' }}>{isEs ? 'Duración' : 'Duration'}</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '0.6rem 0.75rem', fontWeight: 600 }}>{isEs ? 'Sesión segura' : 'Secure Session'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>Cookie (HttpOnly)</td>
                  <td style={{ padding: '0.6rem 0.75rem', fontFamily: 'monospace' }}>refresh_token</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Renovación segura de credenciales de sesión' : 'Secure session credential renewal'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Persistente (sesión)' : 'Session-based'}</td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '0.6rem 0.75rem', fontWeight: 600 }}>{isEs ? 'Token de acceso' : 'Access Token'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>LocalStorage</td>
                  <td style={{ padding: '0.6rem 0.75rem', fontFamily: 'monospace' }}>access_token</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Autenticación de peticiones mientras la sesión está activa' : 'Authenticate API requests while signed in'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Hasta cerrar sesión' : 'Until sign-out'}</td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '0.6rem 0.75rem', fontWeight: 600 }}>{isEs ? 'Idioma' : 'Language'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>LocalStorage</td>
                  <td style={{ padding: '0.6rem 0.75rem', fontFamily: 'monospace' }}>language</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Recordar preferencia de idioma (ES / EN)' : 'Remember language preference (ES / EN)'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Persistente local' : 'Local persistent'}</td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '0.6rem 0.75rem', fontWeight: 600 }}>{isEs ? 'Tema visual' : 'Display Theme'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>LocalStorage</td>
                  <td style={{ padding: '0.6rem 0.75rem', fontFamily: 'monospace' }}>theme</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Recordar apariencia (claro / oscuro)' : 'Remember display appearance (light / dark)'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Persistente local' : 'Local persistent'}</td>
                </tr>
                <tr>
                  <td style={{ padding: '0.6rem 0.75rem', fontWeight: 600 }}>{isEs ? 'Aviso de Cookies' : 'Cookie Notice'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>LocalStorage</td>
                  <td style={{ padding: '0.6rem 0.75rem', fontFamily: 'monospace' }}>cookie_consent</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Evitar mostrar reiteradamente el banner de cookies' : 'Dismiss recurring cookie consent banner'}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{isEs ? 'Persistente local' : 'Local persistent'}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="plan-comparison-mobile" style={{ marginTop: '1rem', marginBottom: '1.25rem', gap: '0.65rem' }}>
            {[
              {
                name: isEs ? 'Sesión segura' : 'Secure Session',
                type: 'Cookie (HttpOnly)',
                keyName: 'refresh_token',
                purpose: isEs ? 'Renovación segura de credenciales de sesión' : 'Secure session credential renewal',
                duration: isEs ? 'Persistente (sesión)' : 'Session-based'
              },
              {
                name: isEs ? 'Token de acceso' : 'Access Token',
                type: 'LocalStorage',
                keyName: 'access_token',
                purpose: isEs ? 'Autenticación de peticiones mientras la sesión está activa' : 'Authenticate API requests while signed in',
                duration: isEs ? 'Hasta cerrar sesión' : 'Until sign-out'
              },
              {
                name: isEs ? 'Idioma' : 'Language',
                type: 'LocalStorage',
                keyName: 'language',
                purpose: isEs ? 'Recordar preferencia de idioma (ES / EN)' : 'Remember language preference (ES / EN)',
                duration: isEs ? 'Persistente local' : 'Local persistent'
              },
              {
                name: isEs ? 'Tema visual' : 'Display Theme',
                type: 'LocalStorage',
                keyName: 'theme',
                purpose: isEs ? 'Recordar apariencia (claro / oscuro)' : 'Remember display appearance (light / dark)',
                duration: isEs ? 'Persistente local' : 'Local persistent'
              },
              {
                name: isEs ? 'Aviso de Cookies' : 'Cookie Notice',
                type: 'LocalStorage',
                keyName: 'cookie_consent',
                purpose: isEs ? 'Evitar mostrar reiteradamente el banner de cookies' : 'Dismiss recurring cookie consent banner',
                duration: isEs ? 'Persistente local' : 'Local persistent'
              }
            ].map((row, idx) => (
              <div key={idx} style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.75rem', fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{row.name}</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', background: 'var(--bg-tertiary)', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>{row.type}</span>
                </div>
                <div style={{ fontFamily: 'monospace', fontSize: '0.78rem', color: 'var(--accent-primary)' }}>{row.keyName}</div>
                <div style={{ color: 'var(--text-secondary)', lineHeight: 1.4 }}>{row.purpose}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{isEs ? 'Duración:' : 'Duration:'} {row.duration}</div>
              </div>
            ))}
          </div>

          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.75rem' }}>
            {isEs
              ? 'Puedes eliminar o restringir las cookies y datos locales en cualquier momento a través de la configuración de privacidad de tu navegador web (Chrome, Firefox, Safari o Edge). Ten en cuenta que deshabilitar cookies esenciales cerrará tu sesión activa y te impedirá acceder a tu cuenta.'
              : 'You can delete or restrict cookies and local storage at any time via your web browser privacy settings (Chrome, Firefox, Safari, or Edge). Note that disabling essential cookies will sign you out and prevent account access.'}
          </p>

          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.75rem' }}>
            {isEs
              ? 'Métricas de Red y Rendimiento (Cloudflare): Utilizamos Cloudflare Web Analytics a nivel de infraestructura para medir la velocidad de carga, estabilidad del servicio y volumen de tráfico general. Esta medición es totalmente anónima, no utiliza cookies, no almacena direcciones IP y no realiza seguimiento individual de los usuarios.'
              : 'Network & Performance Metrics (Cloudflare): We use Cloudflare Web Analytics at the infrastructure level to measure loading speeds, service reliability, and aggregate traffic volumes. This measurement is completely anonymous, uses no cookies, does not store IP addresses, and performs no cross-site tracking.'}
          </p>

          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.75rem' }}>
            {isEs
              ? 'Diagnóstico y Reporte de Errores (Sentry): Utilizamos Sentry (Functional Software, Inc.) exclusivamente para detectar excepciones técnicas no controladas, registrar fallos de software y medir la estabilidad del servicio en tiempo real. Esta herramienta recopila únicamente datos técnicos de diagnóstico (como tipo y versión de navegador, sistema operativo y traza del error en el código) para permitirnos corregir fallos con rapidez. Sentry no almacena contraseñas, no realiza seguimiento publicitario ni comercializa tus datos.'
              : 'Error Reporting & Diagnostics (Sentry): We use Sentry (Functional Software, Inc.) exclusively to detect unhandled technical exceptions, capture software crashes, and monitor service stability in real time. This tool collects only technical diagnostic information (such as browser type and version, operating system, and code error stack traces) to enable us to fix bugs promptly. Sentry does not store passwords, does not perform advertising tracking, and never sells your data.'}
          </p>
        </section>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Mail size={20} /> {isEs ? '5. Correos Electrónicos y Comunicaciones' : '5. Email Communications'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Enviamos exclusivamente correos electrónicos transaccionales y de seguridad a través de nuestro proveedor de mensajería (Resend). Estos correos incluyen:'
              : 'We send strictly transactional and security-related emails via our delivery provider (Resend). These emails include:'}
          </p>
          <ul style={{ color: 'var(--text-secondary)', paddingLeft: '1.5rem', marginTop: '0.5rem' }}>
            <li>{isEs ? 'Confirmación y verificación de cuenta al registrarte.' : 'Account confirmation and email verification upon signup.'}</li>
            <li>{isEs ? 'Enlaces seguros para restablecer o cambiar tu contraseña.' : 'Secure links to reset or change your password.'}</li>
            <li>{isEs ? 'Notificaciones de seguridad del sistema (como avisos de cambio de nombre de usuario o cambios críticos).' : 'Security notices (such as username modification alerts or critical account changes).'}</li>
          </ul>
          <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
            {isEs
              ? 'No enviamos boletines publicitarios ni compartimos tu dirección de correo con fines de mercadotecnia de terceros.'
              : 'We do not send marketing newsletters nor share your email address for third-party promotional purposes.'}
          </p>
        </section>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Shield size={20} /> {isEs ? '6. Privacidad del Perfil y Contenido Comunitario' : '6. Profile Privacy & Community Content'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Pathd te permite configurar tu cuenta como Privada en cualquier momento desde los ajustes de perfil:'
              : 'Pathd allows you to configure your account as Private at any time from your profile settings:'}
          </p>
          <ul style={{ color: 'var(--text-secondary)', paddingLeft: '1.5rem', marginTop: '0.5rem' }}>
            <li>
              <strong>{isEs ? 'Perfiles Privados:' : 'Private Profiles:'}</strong> {isEs
                ? 'Tu biblioteca personal, listas creadas y guardadas, estadísticas de consumo y feed de actividad quedan bloqueados para el público general y únicamente pueden ser visualizados por los seguidores que apruebes previamente.'
                : 'Your personal library, created/saved lists, consumption statistics, and activity feed are locked from the general public and can only be viewed by followers you explicitly approve.'}
            </li>
            <li>
              <strong>{isEs ? 'Reseñas y Comentarios Públicos:' : 'Public Reviews and Comments:'}</strong> {isEs
                ? 'Las reseñas y comentarios que decidas publicar voluntariamente en espacios comunitarios (como fichas de obras, guías o eventos del feed) forman parte de la conversación pública y son visibles junto a tu nombre de usuario. Al hacer clic en tu usuario, los visitantes no autorizados verán tu perfil protegido.'
                : 'Reviews and comments you voluntarily post in community spaces (such as media pages, guides, or feed events) are part of public discussions and remain visible alongside your username. Non-approved visitors clicking on your username will see your profile locked.'}
            </li>
          </ul>
        </section>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Database size={20} /> {isEs ? '7. APIs y Servicios de Metadatos de Terceros' : '7. Third-Party APIs & Metadata Services'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Para enriquecer tus listas con carátulas, sinopsis y datos de entretenimiento, Pathd utiliza APIs de metadatos y fuentes de conocimiento abiertas de terceros (como Trakt, IGDB/Twitch, TVMaze, AniList, Open Library, Inventaire, Metron, Fanart.tv, KLIPY y servicios de la Fundación Wikimedia: Wikipedia, Wikidata y Wikimedia Commons). Estos servicios no reciben tus datos personales identificables, únicamente consultas anónimas de búsqueda de contenido multimedia.'
              : 'To enrich your lists with posters, synopses, and entertainment metadata, Pathd integrates with third-party data APIs and open knowledge sources (such as Trakt, IGDB/Twitch, TVMaze, AniList, Open Library, Inventaire, Metron, Fanart.tv, KLIPY, and Wikimedia Foundation services: Wikipedia, Wikidata, and Wikimedia Commons). These services do not receive your personal identifiable information, only anonymized media search queries.'}
          </p>
        </section>

        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Lock size={20} /> {isEs ? '8. Tus Derechos y Eliminación de Datos (GDPR / CCPA)' : '8. Your Rights & Data Deletion (GDPR / CCPA)'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Tienes derecho a acceder, modificar o eliminar todos tus datos en cualquier momento. Puedes borrar tu cuenta por completo desde la sección de Ajustes, lo cual eliminará de forma irreversible todas tus listas, comentarios, reseñas y datos personales de nuestros servidores.'
              : 'You have the right to access, rectify, or delete all your data at any time. You can permanently delete your account from the Settings page, which immediately and irreversibly wipes all your lists, comments, reviews, and personal data from our servers.'}
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Mail size={20} /> {isEs ? '9. Contacto de Privacidad y Soporte' : '9. Privacy & Support Contact'}
          </h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {isEs
              ? 'Si tienes dudas sobre esta Política de Privacidad, pagos, soporte o tus datos personales, puedes escribirnos a '
              : 'If you have any questions regarding this Privacy Policy, billing, support, or your personal data, you can reach us at '}
            <a href="mailto:support@pathd.net" style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>support@pathd.net</a>
            <CopyEmailButton email="support@pathd.net" />.
          </p>
        </section>
      </div>
    </div>
  );
};

export default PrivacyPolicy;
