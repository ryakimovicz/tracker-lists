import React, { createContext, useContext, useState, useEffect } from 'react';
import { apiClient } from '../api/client';

type Language = 'en' | 'es';

interface Translations {
  [key: string]: {
    en: string;
    es: string;
  };
}

const translations: Translations = {
  // Navigation
  navSearch: { en: 'Search', es: 'Buscar' },
  navShelf: { en: 'My Shelf', es: 'Estantería' },
  navAdmin: { en: 'Admin Panel', es: 'Panel de Admin' },
  navLogout: { en: 'Log Out', es: 'Salir' },
  navLogin: { en: 'Log In', es: 'Iniciar Sesión' },
  navRegister: { en: 'Register', es: 'Registrarse' },
  navHome: { en: 'Home', es: 'Inicio' },
  navSocial: { en: 'Social', es: 'Social' },
  navCreate: { en: 'Create', es: 'Crear' },
  navGuides: { en: 'Guides', es: 'Guías' },
  navExplore: { en: 'Explore', es: 'Explorar' },
  navProfile: { en: 'Profile', es: 'Perfil' },
  navSettings: { en: 'Settings', es: 'Ajustes' },
  navUpgradePro: { en: 'Get Premium', es: 'Hacerse Premium' },
  exitAppPrompt: { en: 'Press back again to exit', es: 'Presiona atrás otra vez para salir' },




  // Landing Page
  heroTitleLine1: { en: 'Everything you watch, read, and play.', es: 'Todo lo que ves, lees y juegas.' },
  heroTitleLine2: { en: 'In a single place.', es: 'En un solo lugar.' },
  heroSubtitle: { en: 'Your home for movies, TV shows, anime, books, comics, manga, and games. Track your progress, rate with stars, build chronological universes, and discover your next obsession.', es: 'Tu espacio para películas, series, anime, libros, cómics, mangas y juegos. Registra tu progreso, califica con estrellas, crea universos cronológicos y descubre tu próxima obsesión.' },
  btnStartCollection: { en: 'Get Started for Free', es: 'Empezar gratis' },
  btnExploreGuides: { en: 'Explore Guides', es: 'Explorar guías' },
  
  // Features
  featTrackerTitle: { en: 'All-in-one tracking', es: 'Seguimiento todo en uno' },
  featTrackerDesc: { en: 'Leave spreadsheets and five different apps behind. Track movies, TV shows, anime, books, comics, manga, and games from one profile, with your progress and upcoming releases always up to date.', es: 'Deja atrás las hojas de cálculo y las 5 apps distintas. Lleva el seguimiento de películas, series, anime, libros, cómics, mangas y juegos desde un mismo perfil, con tu progreso y próximos estrenos siempre al día.' },
  
  featSearchTitle: { en: 'Guides to never get lost in any universe', es: 'Guías para no perderte en ningún universo' },
  featSearchDesc: { en: 'Follow or build chronological and thematic orders mixing any format: from a comic to a movie, from a book to a series or a game. Ideal for massive sagas and connected universes.', es: 'Sigue o crea órdenes cronológicos y temáticos mezclando formatos: de un cómic a una película, de un libro a una serie o un juego. Ideal para sagas enormes y universos conectados.' },
  
  featModsTitle: { en: 'Share what you love', es: 'Comparte lo que te apasiona' },
  featModsDesc: { en: 'Follow your friends, discover profiles with your same tastes, post reviews, and join the conversation with reactions and GIFs.', es: 'Sigue a tus amigos, descubre perfiles con tus mismos gustos, publica reseñas y conversa en comunidad con reacciones y GIFs.' },

  featMusicStatsTitle: { en: 'Music & Listening Stats', es: 'Música y estadísticas' },
  featMusicStatsDesc: { en: 'Connect your Last.fm profile, explore artists and albums, and see your real-time scrobbles directly in your unified profile.', es: 'Conecta tu cuenta de Last.fm, explora artistas y álbumes, y visualiza tus scrobbles en tiempo real junto al resto de tu entretenimiento.' },


  // Priority Levels
  priorityOptional: { en: 'Optional', es: 'Opcional' },
  priorityRecommended: { en: 'Recommended', es: 'Recomendado' },
  priorityHighlyRec: { en: 'Highly Recommended', es: 'Altamente Recomendado' },
  priorityMandatory: { en: 'Essential', es: 'Esencial' },
  priorityEssential: { en: 'Essential', es: 'Esencial' },

  // Authentication & Forms
  authEmail: { en: 'Email Address', es: 'Correo Electrónico' },
  authPassword: { en: 'Password', es: 'Contraseña' },
  authConfirmPassword: { en: 'Confirm Password', es: 'Confirmar Contraseña' },
  authUsername: { en: 'Username', es: 'Nombre de usuario' },
  authForgotPassword: { en: 'Forgot Password?', es: '¿Olvidaste tu contraseña?' },
  authResetPasswordTitle: { en: 'Reset Password', es: 'Restablecer Contraseña' },
  authSendResetLink: { en: 'Send Reset Link', es: 'Enviar Enlace de Recuperación' },
  authLoginButton: { en: 'Sign In', es: 'Iniciar Sesión' },
  authRegisterButton: { en: 'Create Account', es: 'Crear Cuenta' },
  authOr: { en: 'Or', es: 'O' },
  authGoogleLogin: { en: 'Sign In with Google', es: 'Iniciar Sesión con Google' },
  authNoAccount: { en: "Don't have an account?", es: '¿No tienes una cuenta?' },
  authHaveAccount: { en: 'Already have an account?', es: '¿Ya tienes una cuenta?' },
  authEmailPlaceholder: { en: 'enter your email', es: 'ingresa tu correo' },
  authPasswordPlaceholder: { en: 'enter your password', es: 'ingresa tu contraseña' },
  authUsernamePlaceholder: { en: 'choose a username', es: 'elige un nombre de usuario' },
  authRegistering: { en: 'Registering...', es: 'Registrando...' },
  authLoggingIn: { en: 'Logging in...', es: 'Iniciando sesión...' },
  authShowPassword: { en: 'Show password', es: 'Mostrar contraseña' },
  authHidePassword: { en: 'Hide password', es: 'Ocultar contraseña' },


  // Auth Errors & Alerts
  errUsernameTaken: { en: 'Username already registered', es: 'El nombre de usuario ya está registrado' },
  errEmailTaken: { en: 'Email already registered', es: 'El correo electrónico ya está registrado' },
  errGoogleAccountExists: { en: 'This email is already registered with Google. Please use "Continue with Google" to log in.', es: 'Este correo ya está registrado con Google. Por favor usa "Continuar con Google" para iniciar sesión.' },
  errAccountUsesGoogle: { en: 'This account was created with Google. Please click "Continue with Google" to log in, or use "Forgot password?" to set a password.', es: 'Esta cuenta fue creada con Google. Por favor pulsa "Continuar con Google" para entrar, o usa "¿Olvidaste tu contraseña?" para crear una.' },
  errRegistrationFailed: { en: 'Registration failed. Username or email might be already taken.', es: 'Error al registrarse. El nombre de usuario o correo podrían estar ya en uso.' },
  errLoginFailed: { en: 'Invalid username/email or password.', es: 'Usuario/correo o contraseña incorrectos.' },
  errPasswordLength: { en: 'Password must be at least 6 characters long.', es: 'La contraseña debe tener al menos 6 caracteres.' },
  errUsernameLength: { en: 'Username must be at least 3 characters long.', es: 'El nombre de usuario debe tener al menos 3 caracteres.' },
  errPasswordsNotMatch: { en: 'Passwords do not match.', es: 'Las contraseñas no coinciden.' },
  errResetTokenMissing: { en: 'Reset token is missing or invalid.', es: 'El token de recuperación falta o no es válido.' },
  errForgotPasswordFailed: { en: 'Failed to request password reset.', es: 'No se pudo solicitar el restablecimiento de contraseña.' },
  errResetPasswordFailed: { en: 'Failed to reset password. Token may have expired.', es: 'No se pudo restablecer la contraseña. El token podría haber expirado.' },

  // Media Categories
  mediaAll: { en: 'All', es: 'Todos' },
  mediaGame: { en: 'Game', es: 'Juego' },
  mediaMovie: { en: 'Movie', es: 'Película' },
  mediaSeries: { en: 'TV Show', es: 'Serie' },
  mediaBook: { en: 'Book', es: 'Libro' },
  mediaAnime: { en: 'Anime', es: 'Anime' },
  mediaEpisode: { en: 'Episode', es: 'Episodio' },
  mediaSeason: { en: 'Season', es: 'Temporada' },
  mediaSpecial: { en: 'Special', es: 'Especial' },
  mediaExtras: { en: 'Extras', es: 'Extras' },
  markSeasonsOnly: { en: 'Seasons only', es: 'Solo temporadas' },
  markSeasonsAndSpecials: { en: 'Seasons + Specials', es: 'Temporadas + Especiales' },
  markAllIncludingExtras: { en: 'All (Seasons, Specials & Extras)', es: 'Todo (Temporadas, Especiales y Extras)' },
  unmarkSeasonsOnly: { en: 'Unmark seasons only', es: 'Desmarcar solo temporadas' },
  unmarkSeasonsAndSpecials: { en: 'Unmark seasons + specials', es: 'Desmarcar temporadas + especiales' },
  unmarkAllIncludingExtras: { en: 'Unmark everything', es: 'Desmarcar todo' },

  // Search Page
  searchTitle: { en: 'Explore media', es: 'Explorar obras' },
  searchPlaceholder: { en: 'Search titles, users, and guides...', es: 'Buscar obras, usuarios y guías...' },
  searchButton: { en: 'Search', es: 'Buscar' },
  searchNoResults: { en: 'No results found.', es: 'No se encontraron resultados.' },
  loadMoreResults: { en: 'Load more results', es: 'Mostrar más resultados' },
  searchAddShelf: { en: 'Add to Shelf', es: 'Añadir a Estantería' },
  searchSelectStatus: { en: 'Select Status', es: 'Seleccionar Estado' },
  searchItemAdded: { en: 'Item added to your shelf!', es: '¡Elemento añadido a tu estantería!' },
  exploreNew: { en: "What's New", es: 'Novedades' },
  exploreTrending: { en: 'Trending', es: 'Tendencias' },
  exploreGuides: { en: 'Guides', es: 'Guías' },
  guidesPopular: { en: 'Most Popular', es: 'Más Populares' },
  guidesTopRated: { en: 'Top Rated', es: 'Mejor Valoradas' },
  guidesMostSaved: { en: 'Most Saved', es: 'Más Guardadas' },
  guidesNew: { en: 'Recently Added', es: 'Nuevas' },
  guidesWorksCount: { en: 'items', es: 'obras' },
  errRateLimit: { en: 'Too many search requests. Please wait a minute.', es: 'Demasiadas búsquedas. Por favor espera un minuto.' },
  errSearchFailed: { en: 'Search failed. Please try again.', es: 'Error al realizar la búsqueda. Inténtalo de nuevo.' },

  // Themes
  themeSystem: { en: 'System', es: 'Sistema' },
  themeLight: { en: 'Light', es: 'Claro' },
  themeDark: { en: 'Dark', es: 'Oscuro' },
};

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>('en');

  useEffect(() => {
    const savedLang = localStorage.getItem('language') as Language;
    if (savedLang === 'en' || savedLang === 'es') {
      setLanguageState(savedLang);
    } else {
      const browserLang = navigator.language.startsWith('es') ? 'es' : 'en';
      setLanguageState(browserLang);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (language === 'es') {
      document.title = 'Pathd • Seguimiento Multimedia y Guías';
      if (metaDesc) {
        metaDesc.setAttribute('content', 'Organiza, descubre y lleva el seguimiento de películas, series, anime, libros, manga, cómics, juegos y música. Crea y explora guías cronológicas comunitarias.');
      }
    } else {
      document.title = 'Pathd • Media Tracker & Guides';
      if (metaDesc) {
        metaDesc.setAttribute('content', 'Track, discover and organize movies, TV shows, anime, books, manga, comics, games, and music. Create and explore community chronological guides.');
      }
    }
  }, [language]);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem('language', lang);
    try {
      sessionStorage.removeItem('pathd_lib_cache');
      sessionStorage.removeItem('pathd_upnext_cache');
      sessionStorage.removeItem('pathd_updates_cache');
      sessionStorage.removeItem('pathd_social_cache');
      sessionStorage.removeItem('pathd_me_cache');
      sessionStorage.removeItem('pathd_act_cache');
    } catch (e) {}
    window.dispatchEvent(new CustomEvent('language-updated', { detail: lang }));

    // Silently persist user's preferred language to backend if authenticated
    const token = localStorage.getItem('access_token');
    if (token) {
      apiClient.put('/users/me/language', { language: lang }).catch(() => {});
    }
  };


  const t = (key: string): string => {
    const translation = translations[key];
    if (!translation) {
      return key; // Fallback to raw key string if translation is missing
    }
    return translation[language];
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useTranslation = () => {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error('useTranslation must be used within a LanguageProvider');
  }
  return context;
};
