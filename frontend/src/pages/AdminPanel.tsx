import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../api/client';

import { useTranslation } from '../context/LanguageContext';
import {
  ShieldAlert,
  Users,
  Search,
  Crown,
  Star,
  Shield,
  Ban,
  AlertTriangle,
  Gift,
  Trash2,
  X,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Clock,
  Mail,
  User as UserIcon,
  MessageSquare,
  FileText,
  Sparkles,
  ExternalLink,
  BarChart3,
  History,
  Activity,
  ChevronDown,
  Check
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from '../components/ConfirmModal';

interface AdminUser {

  id: number;
  username: string;
  email: string;
  photo_url?: string;
  banner_url?: string;
  created_at: string;
  is_admin: boolean;
  is_vip: boolean;
  is_pro: boolean;
  is_pro_paid: boolean;
  plan_tier?: string;
  billing_cycle?: string | null;
  is_pro_cancelled?: boolean;
  has_active_subscription?: boolean;
  pro_expires_at?: string;
  is_suspended: boolean;
  suspended_until?: string;
  suspension_reason?: string;
  admin_warning?: string;
  admin_warning_at?: string;
  lists_count: number;
}

const parseUtcDate = (dateStr?: string | null): Date | null => {
  if (!dateStr) return null;
  let s = String(dateStr).trim();
  if (!s.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(s)) {
    s = `${s.replace(' ', 'T')}Z`;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};

export const AdminPanel: React.FC = () => {
  const { language } = useTranslation();
  const isEs = language === 'es';

  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  type AdminTabType = 'overview' | 'users' | 'reports' | 'audit' | 'health';
  const validAdminTabs: AdminTabType[] = ['overview', 'users', 'reports', 'audit', 'health'];
  const activeTab: AdminTabType = (tabParam && validAdminTabs.includes(tabParam as AdminTabType))
    ? (tabParam as AdminTabType)
    : 'overview';

  const subtabParam = searchParams.get('subtab');
  const validReportTabs = ['media', 'reviews', 'comments', 'lists', 'extensions', 'users'] as const;
  type ReportTabType = typeof validReportTabs[number];
  const reportTab: ReportTabType = (subtabParam && validReportTabs.includes(subtabParam as any))
    ? (subtabParam as ReportTabType)
    : 'media';

  const handleActiveTabChange = (tab: AdminTabType) => {
    const newParams = new URLSearchParams(searchParams);
    if (tab === 'overview') {
      newParams.delete('tab');
      newParams.delete('subtab');
    } else {
      newParams.set('tab', tab);
      if (tab !== 'reports') newParams.delete('subtab');
    }
    setSearchParams(newParams);
  };

  const handleReportTabChange = (subtab: ReportTabType) => {
    const newParams = new URLSearchParams(searchParams);
    newParams.set('tab', 'reports');
    if (subtab === 'media') {
      newParams.delete('subtab');
    } else {
      newParams.set('subtab', subtab);
    }
    setSearchParams(newParams);
  };

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [reports, setReports] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [userPlanFilter, setUserPlanFilter] = useState<string>('');
  const [userStatusFilter, setUserStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);

  // Metrics, Audit Log & API Health states
  const [metrics, setMetrics] = useState<any>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [apiHealth, setApiHealth] = useState<any>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [cacheClearing, setCacheClearing] = useState(false);
  const [cacheFeedback, setCacheFeedback] = useState<string | null>(null);

  // Action states for modal
  const [giftMonths, setGiftMonths] = useState<number>(1);
  const [giftPlanTier, setGiftPlanTier] = useState<'premium' | 'streaming' | 'reading'>('premium');
  const [warningMessage, setWarningMessage] = useState('');
  const [userWarnings, setUserWarnings] = useState<{ id: number; action: string; details?: string; admin_username?: string; created_at?: string }[]>([]);
  const [loadingWarnings, setLoadingWarnings] = useState(false);
  const [mobileFilterSheet, setMobileFilterSheet] = useState<'plan' | 'status' | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const sheetTouchStartYRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (!mobileFilterSheet) {
      setSheetDragY(0);
      return;
    }
    let closedByPopState = false;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    window.history.pushState({ ...(window.history.state || {}), adminFilterSheet: true }, '');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileFilterSheet(null);
    };
    const onPopState = () => {
      closedByPopState = true;
      setMobileFilterSheet(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
      if (!closedByPopState && window.history.state?.adminFilterSheet) {
        window.history.back();
      }
    };
  }, [mobileFilterSheet]);
  const [newUserIdInput, setNewUserIdInput] = useState<number | string>('');
  const [newUsernameInput, setNewUsernameInput] = useState<string>('');
  
  // Granular suspension states
  const [suspensionValue, setSuspensionValue] = useState<number>(7);
  const [suspensionUnit, setSuspensionUnit] = useState<'hours' | 'days' | 'weeks' | 'months' | 'years' | 'permanent'>('days');
  const [suspensionReason, setSuspensionReason] = useState('');
  
  // Feedback messages
  const [modalFeedback, setModalFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type?: 'danger' | 'warning';
    confirmText?: string;
    onConfirm: () => void;
  } | null>(null);

  const openConfirmDialog = (dialog: {
    title: string;
    message: string;
    type?: 'danger' | 'warning';
    confirmText?: string;
    onConfirm: () => void;
  }, actionName: string = 'confirm') => {
    setConfirmDialog({ ...dialog, isOpen: true });
    if (typeof window !== 'undefined') {
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set('admin_action', actionName);
      const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
      window.history.pushState(window.history.state, '', newRelative);
    }
  };

  const closeConfirmDialog = (useBack: boolean = true) => {
    setConfirmDialog(null);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('admin_action')) {
        if (useBack) {
          window.history.back();
        } else {
          const currentUrl = new URL(window.location.href);
          currentUrl.searchParams.delete('admin_action');
          const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
          window.history.replaceState(window.history.state, '', newRelative);
        }
      }
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      if (!p.get('admin_action')) {
        setConfirmDialog(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const { user: currentUser, logout } = useAuth();
  const navigate = useNavigate();

  const handleChangeUserId = () => {
    if (!selectedUser) return;
    const targetId = Number(newUserIdInput);
    if (!targetId || targetId <= 0) {
      setModalFeedback({ type: 'error', text: isEs ? 'Ingresa un ID válido mayor a 0.' : 'Please enter a valid ID greater than 0.' });
      return;
    }
    if (targetId === selectedUser.id) {
      setModalFeedback({ type: 'error', text: isEs ? 'El usuario ya tiene ese ID.' : 'User already has this ID.' });
      return;
    }

    const isChangingSelf = (currentUser?.id === selectedUser.id);
    openConfirmDialog({
      title: isEs ? '¿Reasignar ID de usuario?' : 'Reassign User ID?',
      message: isEs
        ? `¿Confirmas reasignar al usuario "${selectedUser.username}" del ID #${selectedUser.id} al nuevo ID #${targetId}? ${isChangingSelf ? 'Al cambiar tu propio ID se cerrará tu sesión para que inicies con tus nuevos datos.' : 'Todas sus guías, biblioteca, favoritos y progreso se reasignarán en cascada de forma segura.'}`
        : `Confirm reassigning user "${selectedUser.username}" from ID #${selectedUser.id} to new ID #${targetId}? ${isChangingSelf ? 'Changing your own ID will log you out to authenticate with new ID.' : 'All related guides, library, favorites and progress will be safely remapped in cascade.'}`,
      type: 'warning',
      confirmText: isEs ? 'Reasignar ID' : 'Reassign ID',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setActionLoading(true);
        try {
          const res = await apiClient.post(`/admin/users/${selectedUser.id}/change-id`, { new_id: targetId });
          
          if (res.data.is_self || isChangingSelf) {
            localStorage.removeItem('access_token');
            window.location.href = '/login';
            return;
          }

          const updated = { ...selectedUser, id: targetId };
          setSelectedUser(updated);
          setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
          setNewUserIdInput('');
          setModalFeedback({ type: 'success', text: isEs ? `ID de usuario actualizado a #${targetId} exitosamente.` : `User ID updated to #${targetId} successfully.` });
        } catch (err: any) {
          setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error changing User ID.' });
        } finally {
          setActionLoading(false);
        }
      }
    }, 'change_user_id');
  };

  const handleChangeUsername = () => {
    if (!selectedUser) return;
    const trimmed = newUsernameInput.trim();
    if (!trimmed || trimmed.length < 3 || trimmed.length > 30) {
      setModalFeedback({
        type: 'error',
        text: isEs ? 'El nombre de usuario debe tener entre 3 y 30 caracteres.' : 'Username must be between 3 and 30 characters.'
      });
      return;
    }
    if (trimmed.toLowerCase() === selectedUser.username.toLowerCase() && trimmed === selectedUser.username) {
      setModalFeedback({
        type: 'error',
        text: isEs ? 'El usuario ya tiene ese nombre.' : 'User already has this username.'
      });
      return;
    }

    const isChangingSelf = (currentUser?.id === selectedUser.id);
    openConfirmDialog({
      title: isEs ? '¿Cambiar nombre de usuario?' : 'Change Username?',
      message: isEs
        ? `¿Confirmas cambiar el nombre de usuario de "${selectedUser.username}" a "${trimmed}"? ${isChangingSelf ? 'Al cambiar tu propio nombre de usuario, se actualizará tu perfil.' : 'Se actualizará su perfil y menciones públicas.'}`
        : `Confirm changing username from "${selectedUser.username}" to "${trimmed}"?`,
      type: 'warning',
      confirmText: isEs ? 'Cambiar nombre' : 'Change Username',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setActionLoading(true);
        try {
          const res = await apiClient.put(`/admin/users/${selectedUser.id}/username`, { username: trimmed });
          const updatedUsername = res.data.new_username || trimmed;
          const updated = { ...selectedUser, username: updatedUsername };
          setSelectedUser(updated);
          setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
          setNewUsernameInput(updatedUsername);
          setModalFeedback({
            type: 'success',
            text: res.data.message || (isEs ? `Nombre de usuario actualizado a @${updatedUsername}.` : `Username updated to @${updatedUsername}.`)
          });
        } catch (err: any) {
          setModalFeedback({
            type: 'error',
            text: err.response?.data?.detail || (isEs ? 'Error al cambiar nombre de usuario.' : 'Error changing username.')
          });
        } finally {
          setActionLoading(false);
        }
      }
    });
  };



  const fetchUsers = async (
    query = searchQuery,
    plan = userPlanFilter,
    statusF = userStatusFilter
  ) => {
    setLoading(true);
    try {
      const params: Record<string, any> = { q: query, limit: 100 };
      if (plan) params.plan = plan;
      if (statusF) params.status_filter = statusF;
      const res = await apiClient.get('/admin/users', { params });
      setUsers(res.data.users || []);
    } catch (err) {
      console.error('Error fetching users:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchMetrics = async () => {
    setMetricsLoading(true);
    try {
      const res = await apiClient.get('/admin/metrics');
      setMetrics(res.data);
    } catch (err) {
      console.error('Error fetching metrics:', err);
    } finally {
      setMetricsLoading(false);
    }
  };

  const fetchAuditLogs = async (action = auditActionFilter) => {
    setAuditLoading(true);
    try {
      const params: Record<string, any> = { limit: 100 };
      if (action) params.action = action;
      const res = await apiClient.get('/admin/audit-logs', { params });
      setAuditLogs(res.data.logs || []);
    } catch (err) {
      console.error('Error fetching audit logs:', err);
    } finally {
      setAuditLoading(false);
    }
  };

  const fetchApiHealth = async () => {
    setHealthLoading(true);
    try {
      const res = await apiClient.get('/admin/health/apis');
      setApiHealth(res.data);
    } catch (err) {
      console.error('Error checking API health:', err);
    } finally {
      setHealthLoading(false);
    }
  };

  const handleClearCaches = async () => {
    setCacheClearing(true);
    setCacheFeedback(null);
    try {
      const res = await apiClient.post('/admin/cache/clear');
      try { sessionStorage.removeItem('pathd_explore_cache'); } catch {}
      setCacheFeedback(
        isEs
          ? `Caché limpiada (${res.data.cleared_entries ?? 0} entradas eliminadas).`
          : `Cache cleared (${res.data.cleared_entries ?? 0} entries removed).`
      );
    } catch (err) {
      setCacheFeedback(isEs ? 'Error al limpiar la caché.' : 'Failed to clear cache.');
    } finally {
      setCacheClearing(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'overview' && !metrics && !metricsLoading) {
      fetchMetrics();
    } else if (activeTab === 'audit' && auditLogs.length === 0 && !auditLoading) {
      fetchAuditLogs();
    } else if (activeTab === 'health' && !apiHealth && !healthLoading) {
      fetchApiHealth();
    }
  }, [activeTab]);

  const fetchReports = async () => {
    try {
      const res = await apiClient.get('/admin/reports');
      setReports(res.data);
    } catch (err) {
      console.error('Error fetching reports:', err);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchUsers(searchQuery);
  };

  const handleOpenUserModal = (user: AdminUser) => {
    setSelectedUser(user);
    setNewUserIdInput(user.id);
    setNewUsernameInput(user.username);
    setWarningMessage(user.admin_warning || '');
    setSuspensionReason(user.suspension_reason || '');
    setGiftMonths(1);
    setSuspensionValue(7);
    setSuspensionUnit('days');
    setModalFeedback(null);

    const newParams = new URLSearchParams(searchParams);
    newParams.set('user', String(user.id));
    setSearchParams(newParams);
  };

  const handleCloseUserModal = () => {
    setSelectedUser(null);
    const newParams = new URLSearchParams(searchParams);
    newParams.delete('user');
    setSearchParams(newParams);
  };

  const userParam = searchParams.get('user');

  useEffect(() => {
    fetchUsers();
    fetchReports();
  }, []);

  // When ?user= is in the URL, ensure the corresponding user modal opens
  useEffect(() => {
    if (!userParam) {
      if (selectedUser) {
        setSelectedUser(null);
      }
      return;
    }

    // Check if already open
    if (selectedUser && (String(selectedUser.id) === userParam || selectedUser.username.toLowerCase() === userParam.toLowerCase())) {
      return;
    }

    // Try finding in loaded users first
    const found = users.find(u => String(u.id) === userParam || u.username.toLowerCase() === userParam.toLowerCase());
    if (found) {
      setSelectedUser(found);
      setNewUserIdInput(found.id);
      setNewUsernameInput(found.username);
      setWarningMessage(found.admin_warning || '');
      setSuspensionReason(found.suspension_reason || '');
      setGiftMonths(1);
      setSuspensionValue(7);
      setSuspensionUnit('days');
      setModalFeedback(null);
    } else {
      // Query backend if user is not in current page
      apiClient.get('/admin/users', { params: { q: userParam, limit: 10 } })
        .then(res => {
          const directMatch = (res.data.users || []).find((u: AdminUser) => String(u.id) === userParam || u.username.toLowerCase() === userParam.toLowerCase());
          if (directMatch) {
            setSelectedUser(directMatch);
            setNewUserIdInput(directMatch.id);
            setNewUsernameInput(directMatch.username);
            setWarningMessage(directMatch.admin_warning || '');
            setSuspensionReason(directMatch.suspension_reason || '');
            setGiftMonths(1);
            setSuspensionValue(7);
            setSuspensionUnit('days');
            setModalFeedback(null);
          }
        })
        .catch(console.error);
    }
  }, [userParam, users]);


  // Actions
  const handleToggleVip = async () => {
    if (!selectedUser || selectedUser.is_admin) return;
    setActionLoading(true);
    try {
      const newVip = !selectedUser.is_vip;
      const res = await apiClient.post(`/admin/users/${selectedUser.id}/vip`, { is_vip: newVip });
      const updated = { ...selectedUser, is_vip: res.data.is_vip, is_pro: res.data.is_pro };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      setModalFeedback({
        type: 'success',
        text: isEs ? `Estado VIP ${newVip ? 'habilitado' : 'removido'} con éxito.` : `VIP status ${newVip ? 'enabled' : 'removed'} successfully.`
      });
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error updating VIP status.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleGiftPro = async () => {
    if (!selectedUser || giftMonths <= 0) return;
    setActionLoading(true);
    try {
      const res = await apiClient.post(`/admin/users/${selectedUser.id}/grant-pro`, {
        months: Number(giftMonths),
        plan_tier: giftPlanTier
      });
      const updated = {
        ...selectedUser,
        is_pro: res.data.is_pro,
        is_pro_cancelled: false,
        plan_tier: res.data.plan_tier || giftPlanTier,
        pro_expires_at: res.data.pro_expires_at
      };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      const planLabel = giftPlanTier === 'streaming' ? 'Streaming' : giftPlanTier === 'reading' ? (isEs ? 'Lectura' : 'Reading') : 'Premium';
      setModalFeedback({
        type: 'success',
        text: isEs ? `Se regalaron ${giftMonths} mes(es) de ${planLabel} con éxito.` : `Successfully gifted ${giftMonths} month(s) of ${planLabel}.`
      });
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error granting subscription.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelUserSubscription = () => {
    if (!selectedUser || selectedUser.is_admin || selectedUser.is_vip) return;
    openConfirmDialog({
      title: isEs ? '¿Cancelar renovación?' : 'Cancel Renewal?',
      message: isEs
        ? `¿Estás seguro de que deseas cancelar la renovación automática de la suscripción de "${selectedUser.username}"? Se detendrán los cobros automáticos en Dodo Payments y mantendrá acceso hasta el fin de su período actual.`
        : `Are you sure you want to cancel auto-renewal for "${selectedUser.username}"? Auto-billing will be stopped in Dodo Payments and they keep access until the end of their current period.`,
      type: 'warning',
      confirmText: isEs ? 'Cancelar renovación' : 'Cancel Renewal',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setActionLoading(true);
        try {
          const res = await apiClient.post(`/admin/users/${selectedUser.id}/cancel-subscription`);
          const updated = {
            ...selectedUser,
            is_pro: res.data.is_pro,
            is_pro_cancelled: res.data.is_pro_cancelled,
            pro_expires_at: res.data.pro_expires_at
          };
          setSelectedUser(updated);
          setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
          setModalFeedback({
            type: 'success',
            text: res.data.message || (isEs ? `Renovación de "${selectedUser.username}" cancelada exitosamente.` : `Subscription renewal for "${selectedUser.username}" cancelled successfully.`)
          });
        } catch (err: any) {
          setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error cancelling subscription.' });
        } finally {
          setActionLoading(false);
        }
      }
    }, 'cancel_user_sub');
  };

  const handleRevokeUserPro = () => {
    if (!selectedUser || selectedUser.is_admin || selectedUser.is_vip) return;
    openConfirmDialog({
      title: isEs ? '¿Revocar acceso Premium inmediato?' : 'Revoke Premium Access Immediately?',
      message: isEs
        ? `¿Estás seguro de que deseas revocar inmediatamente el acceso Premium de "${selectedUser.username}"? El usuario pasará al plan Gratuito de forma instantánea.`
        : `Are you sure you want to immediately revoke Premium access for "${selectedUser.username}"? The user will be downgraded to Free instantly.`,
      type: 'danger',
      confirmText: isEs ? 'Revocar Inmediatamente' : 'Revoke Immediately',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setActionLoading(true);
        try {
          const res = await apiClient.post(`/admin/users/${selectedUser.id}/revoke-pro`);
          const updated = {
            ...selectedUser,
            is_pro: false,
            is_pro_cancelled: false,
            pro_expires_at: undefined
          };
          setSelectedUser(updated);
          setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
          setModalFeedback({
            type: 'success',
            text: res.data.message || (isEs ? `Premium revocado para "${selectedUser.username}".` : `Premium revoked for "${selectedUser.username}".`)
          });
        } catch (err: any) {
          setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error revoking Premium.' });
        } finally {
          setActionLoading(false);
        }
      }
    }, 'revoke_user_pro');
  };

  const handleSyncUserSubscription = async () => {
    if (!selectedUser) return;
    setActionLoading(true);
    try {
      const res = await apiClient.post(`/admin/users/${selectedUser.id}/sync-subscription`);
      const updated = {
        ...selectedUser,
        is_pro: res.data.is_pro,
        is_pro_cancelled: res.data.is_pro_cancelled,
        pro_expires_at: res.data.pro_expires_at
      };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      setModalFeedback({
        type: 'success',
        text: res.data.message || (isEs ? 'Suscripción sincronizada con Dodo con éxito.' : 'Subscription synced with Dodo successfully.')
      });
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error syncing with Dodo.' });
    } finally {
      setActionLoading(false);
    }
  };

  const fetchUserWarnings = async (userId: number) => {
    setLoadingWarnings(true);
    try {
      const res = await apiClient.get(`/admin/users/${userId}/warnings`);
      setUserWarnings(Array.isArray(res.data) ? res.data : []);
    } catch {
      setUserWarnings([]);
    } finally {
      setLoadingWarnings(false);
    }
  };

  useEffect(() => {
    if (selectedUser?.id) {
      fetchUserWarnings(selectedUser.id);
    } else {
      setUserWarnings([]);
    }
  }, [selectedUser?.id]);

  const handleSendWarning = async () => {
    if (!selectedUser || !warningMessage.trim()) return;
    setActionLoading(true);
    try {
      const res = await apiClient.post(`/admin/users/${selectedUser.id}/warn`, { message: warningMessage });
      const updated = { ...selectedUser, admin_warning: res.data.admin_warning };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      fetchUserWarnings(selectedUser.id);
      setModalFeedback({
        type: 'success',
        text: isEs ? 'Alerta/Advertencia enviada al usuario.' : 'Warning alert sent to user.'
      });
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error sending warning.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleClearWarning = async () => {
    if (!selectedUser) return;
    setActionLoading(true);
    try {
      await apiClient.delete(`/admin/users/${selectedUser.id}/warn`);
      const updated = { ...selectedUser, admin_warning: undefined, admin_warning_at: undefined };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      setWarningMessage('');
      fetchUserWarnings(selectedUser.id);
      setModalFeedback({
        type: 'success',
        text: isEs ? 'Advertencia quitada correctamente.' : 'Warning cleared successfully.'
      });
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error clearing warning.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleSuspendUser = async () => {
    if (!selectedUser) return;
    setActionLoading(true);
    setModalFeedback(null);
    try {
      const payload: any = {
        duration_value: suspensionValue,
        duration_unit: suspensionUnit,
        value: suspensionValue,
        unit: suspensionUnit,
        reason: suspensionReason.trim() || undefined
      };
      const res = await apiClient.post(`/admin/users/${selectedUser.id}/suspend`, payload);
      const updated = {
        ...selectedUser,
        is_suspended: res.data.is_suspended,
        suspended_until: res.data.suspended_until,
        suspension_reason: res.data.suspension_reason
      };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      setModalFeedback({
        type: 'success',
        text: isEs ? `Usuario "${selectedUser.username}" suspendido correctamente.` : `User "${selectedUser.username}" suspended successfully.`
      });
      setSuspensionReason('');
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error suspending user.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnsuspendUser = async () => {
    if (!selectedUser) return;
    setActionLoading(true);
    setModalFeedback(null);
    try {
      const res = await apiClient.post(`/admin/users/${selectedUser.id}/unsuspend`);
      const updated = {
        ...selectedUser,
        is_suspended: res.data.is_suspended,
        suspended_until: undefined,
        suspension_reason: undefined
      };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => u.id === selectedUser.id ? updated : u));
      setModalFeedback({
        type: 'success',
        text: isEs ? `Suspensión de "${selectedUser.username}" removida.` : `Suspension for "${selectedUser.username}" removed.`
      });
    } catch (err: any) {
      setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error removing suspension.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteUser = () => {
    if (!selectedUser) return;
    openConfirmDialog({
      title: isEs ? '¿Eliminar usuario permanentemente?' : 'Permanently Delete User?',
      message: isEs
        ? `¿Estás seguro de que deseas eliminar permanentemente al usuario "${selectedUser.username}"? Esta acción no se puede deshacer.`
        : `Are you sure you want to permanently delete user "${selectedUser.username}"? This cannot be undone.`,
      type: 'danger',
      confirmText: isEs ? 'Eliminar usuario' : 'Delete User',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setActionLoading(true);
        try {
          await apiClient.delete(`/admin/users/${selectedUser.id}`);
          setUsers(prev => prev.filter(u => u.id !== selectedUser.id));
          handleCloseUserModal();
        } catch (err: any) {
          setModalFeedback({ type: 'error', text: err.response?.data?.detail || 'Error deleting user.' });
        } finally {
          setActionLoading(false);
        }
      }
    }, 'delete_user');
  };

  const handleDeleteUserShelf = (targetUser?: AdminUser) => {
    const userToWipe = targetUser || selectedUser;
    if (!userToWipe) return;

    openConfirmDialog({
      title: isEs ? '¿Eliminar toda la estantería?' : 'Delete Entire Shelf?',
      message: isEs
        ? `¿Estás seguro de que deseas vaciar por completo la estantería de "${userToWipe.username}"? Se eliminarán todas sus obras, episodios vistos, números de cómics, progreso, valoraciones, reseñas y favoritos. La música y listas personalizadas no se verán afectadas. Esta acción no se puede deshacer.`
        : `Are you sure you want to completely clear "${userToWipe.username}"'s shelf? All shelf works, watched episodes, comic issues, progress, ratings, reviews, and favorites will be deleted. Music and custom lists will not be affected. This cannot be undone.`,
      type: 'danger',
      confirmText: isEs ? 'Vaciar estantería' : 'Clear Shelf',
      onConfirm: async () => {
        closeConfirmDialog(false);
        setActionLoading(true);
        try {
          const res = await apiClient.delete(`/admin/users/${userToWipe.id}/shelf`);
          const msg = res.data?.message || (isEs ? `Estantería de "${userToWipe.username}" eliminada correctamente.` : `Shelf for "${userToWipe.username}" cleared successfully.`);
          
          if (selectedUser && selectedUser.id === userToWipe.id) {
            setModalFeedback({ type: 'success', text: msg });
          } else {
            alert(msg);
          }

          // If the admin wiped their own shelf, clear client shelf caches and broadcast events
          if (currentUser && currentUser.id === userToWipe.id) {
            try {
              localStorage.removeItem('pathd_shelf_cache');
              localStorage.removeItem('pathd_lib_cache');
              sessionStorage.removeItem('pathd_lib_cache');
            } catch (_) {}
            window.dispatchEvent(new CustomEvent('library-updated'));
            window.dispatchEvent(new CustomEvent('progress-updated'));
          }
        } catch (err: any) {
          const errorMsg = err.response?.data?.detail || (isEs ? 'Error al eliminar la estantería.' : 'Error deleting shelf.');
          if (selectedUser && selectedUser.id === userToWipe.id) {
            setModalFeedback({ type: 'error', text: errorMsg });
          } else {
            alert(errorMsg);
          }
        } finally {
          setActionLoading(false);
        }
      }
    }, 'delete_shelf');
  };

  const handleDeleteReportItem = async (type: 'list' | 'comment' | 'activity_comment' | 'review' | 'media_comment', id: number) => {
    try {
      if (type === 'list') await apiClient.delete(`/admin/lists/${id}`);
      if (type === 'comment') await apiClient.delete(`/admin/comments/${id}`);
      if (type === 'activity_comment') await apiClient.delete(`/admin/activity-comments/${id}`);
      if (type === 'review' || type === 'media_comment') await apiClient.delete(`/admin/reviews/${id}`);
      fetchReports();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDismissReport = async (
    type: 'comment' | 'activity_comment' | 'review' | 'list' | 'media_comment',
    reportIds: number | number[]
  ) => {
    const ids = Array.isArray(reportIds) ? reportIds : [reportIds];
    try {
      await Promise.all(
        ids.map((reportId) => {
          if (type === 'comment') return apiClient.delete(`/admin/reports/comment/${reportId}`);
          if (type === 'activity_comment') return apiClient.delete(`/admin/reports/activity-comment/${reportId}`);
          if (type === 'review' || type === 'media_comment') return apiClient.delete(`/admin/reports/review/${reportId}`);
          if (type === 'list') return apiClient.delete(`/admin/reports/list/${reportId}`);
          return Promise.resolve();
        })
      );
      fetchReports();
    } catch (e) {
      console.error(e);
    }
  };

  const formatReportDate = (dt?: string) => {
    if (!dt) return '';
    try {
      return new Date(dt).toLocaleDateString(isEs ? 'es-ES' : 'en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  };

  const groupReportsByKey = (items: any[], getKey: (r: any) => string) => {
    const map = new Map<string, { primary: any; entries: any[]; reportIds: number[] }>();
    for (const item of items || []) {
      const key = getKey(item);
      const existing = map.get(key);
      if (existing) {
        existing.entries.push(item);
        existing.reportIds.push(item.report_id);
      } else {
        map.set(key, { primary: item, entries: [item], reportIds: [item.report_id] });
      }
    }
    return Array.from(map.values());
  };

  const handleInspectUserFromReport = async (userId: number) => {
    if (!userId) return;
    try {
      const res = await apiClient.get('/admin/users', { params: { q: String(userId), limit: 10 } });
      const found = (res.data.users || []).find((u: AdminUser) => u.id === userId);
      if (found) {
        handleOpenUserModal(found);
      } else {
        alert(isEs ? 'Usuario no encontrado.' : 'User not found.');
      }
    } catch (err) {
      console.error('Error fetching user for modal:', err);
    }
  };

  const handleBanMedia = async (item_type: string, external_id: string, title?: string, reason?: string) => {
    try {
      await apiClient.post('/admin/media/ban', { item_type, external_id, title, reason });
      try { sessionStorage.removeItem('pathd_explore_cache'); } catch (e) {}
      fetchReports();
    } catch (e) {
      console.error(e);
    }
  };

  const handleUnbanMedia = async (blocked_id: number) => {
    try {
      await apiClient.delete(`/admin/media/unban/${blocked_id}`);
      try { sessionStorage.removeItem('pathd_explore_cache'); } catch (e) {}
      fetchReports();
    } catch (e) {
      console.error(e);
    }
  };

  // Franchise/Sagas Ban Handlers
  const [franchiseQuery, setFranchiseQuery] = useState('');
  const [franchiseResults, setFranchiseResults] = useState<any[]>([]);
  const [isSearchingFranchise, setIsSearchingFranchise] = useState(false);
  const [franchiseSearchFeedback, setFranchiseSearchFeedback] = useState<string | null>(null);

  const handleSearchFranchises = async () => {
    if (!franchiseQuery || franchiseQuery.trim().length < 2) return;
    setIsSearchingFranchise(true);
    setFranchiseSearchFeedback(null);
    try {
      const res = await apiClient.get(`/admin/franchises/search?query=${encodeURIComponent(franchiseQuery.trim())}`);
      setFranchiseResults(res.data || []);
      if (!res.data || res.data.length === 0) {
        setFranchiseSearchFeedback(isEs ? 'No se encontraron sagas ni editoriales con ese nombre.' : 'No sagas or publishers found with that name.');
      }
    } catch (err: any) {
      setFranchiseSearchFeedback(isEs ? 'Error buscando sagas.' : 'Error searching sagas.');
    } finally {
      setIsSearchingFranchise(false);
    }
  };

  const handleBanFranchise = async (target_type: string, target_id: string, name: string) => {
    try {
      await apiClient.post('/admin/franchises/ban', {
        target_type,
        target_id,
        name,
        item_type: 'comic',
        reason: 'Bloqueado por moderación de admin'
      });
      try { sessionStorage.removeItem('pathd_explore_cache'); } catch (e) {}
      fetchReports();
      setFranchiseResults(prev => prev.filter(r => r.target_id !== target_id));
      setFranchiseSearchFeedback(isEs ? `¡'${name}' fue bloqueada con éxito!` : `Successfully blocked '${name}'!`);
    } catch (err: any) {
      console.error(err);
    }
  };

  const [banningReportFranchiseId, setBanningReportFranchiseId] = useState<number | null>(null);

  const handleBanFranchiseFromReport = async (report: any) => {
    setBanningReportFranchiseId(report.report_id);
    try {
      // 1. Resolve parent franchise from reported media
      const res = await apiClient.get(`/admin/franchises/resolve-from-media?external_id=${encodeURIComponent(report.external_id)}&item_type=${encodeURIComponent(report.item_type || 'comic')}&title=${encodeURIComponent(report.title || '')}`);
      const candidates = res.data || [];
      
      let target_type = 'volume';
      let target_id = `cv_volume_${report.external_id.replace('cv_issue_', '').replace('cv_', '')}`;
      let name = report.title;

      if (candidates.length > 0) {
        target_type = candidates[0].target_type;
        target_id = candidates[0].target_id;
        name = candidates[0].name;
      }

      await apiClient.post('/admin/franchises/ban', {
        target_type,
        target_id,
        name,
        item_type: report.item_type || 'comic',
        reason: `Bloqueo de saga/revista tras reporte: ${report.reason || 'Contenido explícito'}`
      });

      // Clear local explore cache so the admin immediately sees updated results
      try {
        sessionStorage.removeItem('pathd_explore_cache');
      } catch (e) {}

      // 2. Also ensure this specific media item is deleted / reported items refreshed
      try {
        await apiClient.delete(`/admin/reports/media/${report.report_id}`);
      } catch (e) {}

      fetchReports();
    } catch (err: any) {
      console.error("Error banning franchise from report:", err);
    } finally {
      setBanningReportFranchiseId(null);
    }
  };

  const handleUnbanFranchise = async (blocked_id: number) => {
    try {
      await apiClient.delete(`/admin/franchises/unban/${blocked_id}`);
      fetchReports();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDismissMediaReport = async (report_id: number) => {
    try {
      await apiClient.delete(`/admin/reports/media/${report_id}`);
      fetchReports();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="admin-page-container" style={{ maxWidth: 1100, margin: '2rem auto', padding: '0 1rem', textAlign: 'left' }}>
      {/* Header */}
      <div className="glass-card admin-header-card" style={{ padding: '1.75rem 2rem', borderRadius: 16, marginBottom: '2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.8rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <ShieldAlert size={28} color="#ef4444" /> {isEs ? 'Panel de administración' : 'Admin Dashboard'}
            </h1>
            <p style={{ margin: '0.3rem 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              {isEs ? 'Gestión centralizada de usuarios, privilegios VIP, Premium y moderación.' : 'Centralized management for users, VIP status, Premium perks, and moderation.'}
            </p>
          </div>

          {/* Quick Tab Switcher */}
          <div className="admin-tabs-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', background: 'rgba(255, 255, 255, 0.05)', padding: '0.3rem', borderRadius: 12 }}>
            <button
              onClick={() => handleActiveTabChange('overview')}
              className={activeTab === 'overview' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', borderRadius: 8 }}
            >
              <BarChart3 size={15} /> {isEs ? 'Resumen' : 'Overview'}
            </button>
            <button
              onClick={() => handleActiveTabChange('users')}
              className={activeTab === 'users' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', borderRadius: 8 }}
            >
              <Users size={15} /> {isEs ? 'Usuarios' : 'Users'} ({users.length})
            </button>
            <button
              onClick={() => handleActiveTabChange('reports')}
              className={activeTab === 'reports' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', borderRadius: 8 }}
            >
              <ShieldAlert size={15} /> {isEs ? 'Reportes' : 'Reports'}
              {metrics?.reports?.total > 0 && (
                <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '0.05rem 0.42rem', borderRadius: 999, background: '#ef4444', color: '#fff' }}>
                  {metrics.reports.total}
                </span>
              )}
            </button>
            <button
              onClick={() => handleActiveTabChange('audit')}
              className={activeTab === 'audit' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', borderRadius: 8 }}
            >
              <History size={15} /> {isEs ? 'Registro' : 'Audit Log'}
            </button>
            <button
              onClick={() => handleActiveTabChange('health')}
              className={activeTab === 'health' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', borderRadius: 8 }}
            >
              <Activity size={15} /> {isEs ? 'Salud APIs' : 'API Health'}
            </button>
          </div>
        </div>
      </div>

      {/* Overview / Metrics Tab */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
              <BarChart3 size={20} color="var(--accent-primary)" /> {isEs ? 'Resumen general de Pathd' : 'Pathd Overview & Metrics'}
            </h3>
            <button
              type="button"
              onClick={fetchMetrics}
              disabled={metricsLoading}
              className="btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}
            >
              <RefreshCw size={15} className={metricsLoading ? 'spin' : ''} /> {isEs ? 'Actualizar métricas' : 'Refresh Metrics'}
            </button>
          </div>

          {metricsLoading && !metrics ? (
            <div className="glass-card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
              <RefreshCw size={24} className="spin" style={{ marginBottom: '0.5rem' }} />
              <div>{isEs ? 'Cargando métricas...' : 'Loading metrics...'}</div>
            </div>
          ) : metrics ? (
            <>
              {/* KPI Row */}
              <div className="admin-kpi-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1rem' }}>
                <div className="glass-card" style={{ padding: '1.25rem', borderRadius: 14 }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{isEs ? 'Usuarios totales' : 'Total Users'}</div>
                  <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.25rem 0' }}>{metrics.users.total}</div>
                  <div style={{ fontSize: '0.78rem', color: '#10b981' }}>
                    +{metrics.users.new_24h} (24h) · +{metrics.users.new_7d} (7d) · +{metrics.users.new_30d} (30d)
                  </div>
                </div>

                <div className="glass-card" style={{ padding: '1.25rem', borderRadius: 14 }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{isEs ? 'MRR estimado (Dodo)' : 'Estimated MRR (Dodo)'}</div>
                  <div style={{ fontSize: '2rem', fontWeight: 800, color: '#f59e0b', margin: '0.25rem 0' }}>
                    ${Number(metrics.revenue.estimated_mrr_usd || 0).toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {isEs ? 'Suscripciones pagas activas' : 'Active paid subscriptions'} · {metrics.users.cancelling} {isEs ? 'cancelando' : 'cancelling'}
                  </div>
                </div>

                <div
                  className="glass-card"
                  onClick={() => handleActiveTabChange('reports')}
                  style={{
                    padding: '1.25rem',
                    borderRadius: 14,
                    cursor: 'pointer',
                    border: metrics.reports.total > 0 ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid var(--border-color)'
                  }}
                >
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{isEs ? 'Reportes pendientes' : 'Pending Reports'}</div>
                  <div style={{ fontSize: '2rem', fontWeight: 800, color: metrics.reports.total > 0 ? '#ef4444' : '#10b981', margin: '0.25rem 0' }}>
                    {metrics.reports.total}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {metrics.reports.media} {isEs ? 'obras' : 'media'} · {metrics.reports.lists} {isEs ? 'guías' : 'guides'} · {metrics.reports.reviews} {isEs ? 'reseñas' : 'reviews'} · {metrics.reports.comments} {isEs ? 'coment.' : 'comments'}
                  </div>
                </div>

                <div className="glass-card" style={{ padding: '1.25rem', borderRadius: 14 }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{isEs ? 'Contenido comunidad' : 'Community Content'}</div>
                  <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--accent-primary)', margin: '0.25rem 0' }}>{metrics.content.published_guides}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {isEs ? 'guías' : 'guides'} · {metrics.content.reviews} {isEs ? 'reseñas' : 'reviews'} · {metrics.content.comments} {isEs ? 'comentarios' : 'comments'}
                  </div>
                </div>
              </div>

              {/* Plan Distribution */}
              <div className="glass-card" style={{ padding: '1.35rem 1.5rem', borderRadius: 14 }}>
                <h4 style={{ margin: '0 0 1rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
                  {isEs ? 'Distribución de cuentas por plan y estado' : 'Account Breakdown by Plan & Status'}
                </h4>
                <div className="admin-dist-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem' }}>
                  {[
                    { key: 'free', label: isEs ? 'Gratis' : 'Free', val: metrics.users.plans.free, color: '#94a3b8' },
                    { key: 'premium', label: 'Premium', val: metrics.users.plans.premium, color: '#f59e0b' },
                    { key: 'vip', label: 'VIP / Admin', val: metrics.users.plans.vip, color: '#8b5cf6' },
                    { key: 'suspended', label: isEs ? 'Suspendidos' : 'Suspended', val: metrics.users.suspended, color: '#ef4444' },
                  ].map((item) => (
                    <div
                      key={item.key}
                      onClick={() => {
                        if (item.key === 'suspended') {
                          setUserPlanFilter('');
                          setUserStatusFilter('suspended');
                          fetchUsers(searchQuery, '', 'suspended');
                        } else {
                          setUserPlanFilter(item.key);
                          setUserStatusFilter('');
                          fetchUsers(searchQuery, item.key, '');
                        }
                        handleActiveTabChange('users');
                      }}
                      style={{
                        padding: '0.9rem 1rem',
                        borderRadius: 10,
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid var(--border-color)',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: item.color }}>{item.label}</div>
                      <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '0.2rem' }}>{item.val}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Users Tab */}
      {activeTab === 'users' && (
        <div>

          {/* Search bar and refresh */}
          <div className="admin-search-bar" style={{ display: 'flex', gap: '1rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
            <form onSubmit={handleSearchSubmit} style={{ flex: 1, minWidth: 280, display: 'flex', gap: '0.5rem' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={18} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder={isEs ? 'Buscar por usuario o email...' : 'Search by username or email...'}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="input-field"
                  style={{ width: '100%', paddingLeft: '2.5rem', boxSizing: 'border-box' }}
                />
              </div>
              <button type="submit" className="btn-primary" style={{ padding: '0 1.25rem' }}>
                {isEs ? 'Buscar' : 'Search'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => fetchUsers(searchQuery, userPlanFilter, userStatusFilter)}
              className="btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              title={isEs ? 'Recargar lista' : 'Reload list'}
            >
              <RefreshCw size={16} /> {isEs ? 'Actualizar' : 'Refresh'}
            </button>
          </div>

          {/* Quick Filters by Plan & Status */}
          <div className="admin-filters-desktop" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.25rem' }}>
            <div className="admin-filter-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginRight: '0.15rem', flexShrink: 0 }}>
                {isEs ? 'Plan:' : 'Plan:'}
              </span>
              {[
                { id: '', label: isEs ? 'Todos' : 'All' },
                { id: 'free', label: isEs ? 'Gratis' : 'Free' },
                { id: 'premium', label: 'Premium' },
                { id: 'vip', label: 'VIP' },
              ].map((p) => (
                <button
                  key={p.id || 'all-plans'}
                  type="button"
                  onClick={() => {
                    setUserPlanFilter(p.id);
                    fetchUsers(searchQuery, p.id, userStatusFilter);
                  }}
                  className={userPlanFilter === p.id ? 'btn-primary' : 'btn-secondary'}
                  style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem', borderRadius: 999, whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="admin-filter-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginRight: '0.15rem', flexShrink: 0 }}>
                {isEs ? 'Estado:' : 'Status:'}
              </span>
              {[
                { id: '', label: isEs ? 'Todos' : 'All' },
                { id: 'suspended', label: isEs ? 'Suspendidos' : 'Suspended' },
                { id: 'cancelling', label: isEs ? 'Cancelando' : 'Cancelling' },
              ].map((st) => (
                <button
                  key={st.id || 'all-status'}
                  type="button"
                  onClick={() => {
                    setUserStatusFilter(st.id);
                    fetchUsers(searchQuery, userPlanFilter, st.id);
                  }}
                  className={userStatusFilter === st.id ? 'btn-primary' : 'btn-secondary'}
                  style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem', borderRadius: 999, whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          <div className="admin-filters-mobile" style={{ marginBottom: '1rem' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setMobileFilterSheet('plan')}
              style={{
                width: '100%',
                minHeight: 42,
                padding: '0.45rem 0.75rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.4rem',
                borderRadius: 10,
              }}
            >
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
                <span style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
                  {isEs ? 'Plan' : 'Plan'}
                </span>
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {userPlanFilter === 'free'
                    ? (isEs ? 'Gratis' : 'Free')
                    : userPlanFilter === 'premium'
                    ? 'Premium'
                    : userPlanFilter === 'vip'
                    ? 'VIP'
                    : (isEs ? 'Todos' : 'All')}
                </span>
              </span>
              <ChevronDown size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            </button>

            <button
              type="button"
              className="btn-secondary"
              onClick={() => setMobileFilterSheet('status')}
              style={{
                width: '100%',
                minHeight: 42,
                padding: '0.45rem 0.75rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.4rem',
                borderRadius: 10,
              }}
            >
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
                <span style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
                  {isEs ? 'Estado' : 'Status'}
                </span>
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {userStatusFilter === 'suspended'
                    ? (isEs ? 'Suspendidos' : 'Suspended')
                    : userStatusFilter === 'cancelling'
                    ? (isEs ? 'Cancelando' : 'Cancelling')
                    : (isEs ? 'Todos' : 'All')}
                </span>
              </span>
              <ChevronDown size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            </button>
          </div>

          {mobileFilterSheet && createPortal(
            <div
              onClick={() => setMobileFilterSheet(null)}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 10050,
                background: 'rgba(0, 0, 0, 0.6)',
                backdropFilter: 'blur(4px)',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                touchAction: 'none',
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => {
                  sheetTouchStartYRef.current = e.touches[0].clientY;
                }}
                onTouchMove={(e) => {
                  if (sheetTouchStartYRef.current === null) return;
                  const dy = e.touches[0].clientY - sheetTouchStartYRef.current;
                  setSheetDragY(dy > 0 ? dy : 0);
                }}
                onTouchEnd={() => {
                  if (sheetDragY > 70) {
                    setMobileFilterSheet(null);
                  }
                  setSheetDragY(0);
                  sheetTouchStartYRef.current = null;
                }}
                style={{
                  width: '100%',
                  background: 'var(--bg-card-solid, #121826)',
                  borderTop: '1px solid var(--border-color)',
                  borderRadius: '20px 20px 0 0',
                  padding: '0.75rem 1rem calc(1.25rem + env(safe-area-inset-bottom, 0px))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                  boxShadow: '0 -12px 40px rgba(0, 0, 0, 0.5)',
                  transform: `translateY(${sheetDragY}px)`,
                  transition: sheetDragY === 0 ? 'transform 0.2s ease' : 'none',
                  touchAction: 'none',
                }}
              >
                <div style={{ width: 38, height: 4, borderRadius: 999, background: 'rgba(148, 163, 184, 0.45)', margin: '0 auto 0.5rem' }} />
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.25rem', paddingLeft: '0.25rem' }}>
                  {mobileFilterSheet === 'plan'
                    ? (isEs ? 'Filtrar por plan' : 'Filter by plan')
                    : (isEs ? 'Filtrar por estado' : 'Filter by status')}
                </div>
                {(mobileFilterSheet === 'plan'
                  ? [
                      { id: '', label: isEs ? 'Todos' : 'All' },
                      { id: 'free', label: isEs ? 'Gratis' : 'Free' },
                      { id: 'premium', label: 'Premium' },
                      { id: 'vip', label: 'VIP' },
                    ]
                  : [
                      { id: '', label: isEs ? 'Todos' : 'All' },
                      { id: 'suspended', label: isEs ? 'Suspendidos' : 'Suspended' },
                      { id: 'cancelling', label: isEs ? 'Cancelando' : 'Cancelling' },
                    ]
                ).map((opt) => {
                  const isActive =
                    mobileFilterSheet === 'plan'
                      ? userPlanFilter === opt.id
                      : userStatusFilter === opt.id;
                  return (
                    <button
                      key={opt.id || 'all'}
                      type="button"
                      onClick={() => {
                        if (mobileFilterSheet === 'plan') {
                          setUserPlanFilter(opt.id);
                          fetchUsers(searchQuery, opt.id, userStatusFilter);
                        } else {
                          setUserStatusFilter(opt.id);
                          fetchUsers(searchQuery, userPlanFilter, opt.id);
                        }
                        setMobileFilterSheet(null);
                      }}
                      style={{
                        width: '100%',
                        minHeight: 46,
                        padding: '0.65rem 0.9rem',
                        borderRadius: 12,
                        border: isActive ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                        background: isActive ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)' : 'rgba(255, 255, 255, 0.03)',
                        color: isActive ? 'var(--accent-primary)' : 'var(--text-primary)',
                        fontSize: '0.92rem',
                        fontWeight: isActive ? 700 : 500,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                      }}
                    >
                      <span>{opt.label}</span>
                      {isActive && <Check size={17} />}
                    </button>
                  );
                })}
              </div>
            </div>,
            document.body
          )}

          {/* Users List Grid */}
          {loading ? (
            <div className="glass-card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
              <RefreshCw size={24} className="spin" style={{ marginBottom: '0.5rem' }} />
              <div>{isEs ? 'Cargando usuarios...' : 'Loading users...'}</div>
            </div>
          ) : users.length === 0 ? (
            <div className="glass-card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
              {isEs ? 'No se encontraron usuarios coincidentes.' : 'No matching users found.'}
            </div>
          ) : (
            <div className="admin-users-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
              {users.map(u => (
                <div
                  key={u.id}
                  onClick={() => handleOpenUserModal(u)}
                  className="glass-card"
                  style={{
                    padding: '1.25rem',
                    borderRadius: 14,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    border: u.is_suspended ? '1px solid rgba(239, 68, 68, 0.5)' : '1px solid var(--border-color)',
                    background: u.is_suspended ? 'rgba(239, 68, 68, 0.05)' : undefined
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.borderColor = 'var(--accent-primary)';
                    e.currentTarget.style.transform = 'translateY(-2px)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.borderColor = u.is_suspended ? 'rgba(239, 68, 68, 0.5)' : 'var(--border-color)';
                    e.currentTarget.style.transform = 'translateY(0)';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', marginBottom: '0.8rem' }}>
                    {u.photo_url ? (
                      <img src={u.photo_url} alt={u.username} style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover' }} />
                    ) : (
                      <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700 }}>
                        {u.username.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.username}</span>
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {u.email}
                      </div>
                    </div>
                  </div>

                  {/* Badges */}
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                    {u.is_admin && (
                      <span style={{ fontSize: '0.7rem', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', padding: '0.15rem 0.45rem', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Shield size={10} /> ADMIN
                      </span>
                    )}

                    {u.is_vip && (
                      <span style={{ fontSize: '0.7rem', background: 'linear-gradient(135deg, #8b5cf6, #6d28d9)', color: 'white', padding: '0.15rem 0.45rem', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Crown size={12} fill="white" /> VIP
                      </span>
                    )}

                    {u.is_pro && (
                      <span style={{ fontSize: '0.7rem', background: u.is_pro_cancelled ? 'rgba(239, 68, 68, 0.15)' : 'linear-gradient(135deg, #f59e0b, #d97706)', color: u.is_pro_cancelled ? '#ef4444' : 'white', border: u.is_pro_cancelled ? '1px solid rgba(239, 68, 68, 0.3)' : 'none', padding: '0.15rem 0.45rem', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Crown size={12} /> {u.is_pro_cancelled ? (isEs ? 'PREMIUM (CANCELADO)' : 'PREMIUM (CANCELLED)') : 'PREMIUM'}
                        {u.pro_expires_at && (
                          <span style={{ opacity: 0.9, fontWeight: 500, fontSize: '0.65rem', marginLeft: '0.25rem' }}>
                            • {new Date(u.pro_expires_at).toLocaleDateString()}
                          </span>
                        )}
                      </span>
                    )}

                    {u.is_suspended && (
                      <span style={{ fontSize: '0.7rem', background: 'rgba(239, 68, 68, 0.2)', color: '#ef4444', padding: '0.15rem 0.45rem', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Ban size={10} /> {isEs ? 'SUSPENDIDO' : 'SUSPENDED'}
                      </span>
                    )}

                    {u.admin_warning && (
                      <span style={{ fontSize: '0.7rem', background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b', padding: '0.15rem 0.45rem', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <AlertTriangle size={10} /> {isEs ? 'ALERTA' : 'WARNED'}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-muted)', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '0.5rem' }}>
                    <span>ID: #{u.id} • {u.lists_count} {isEs ? 'listas' : 'lists'}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteUserShelf(u);
                        }}
                        title={isEs ? 'Eliminar toda la estantería' : 'Delete entire shelf'}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          padding: '0.2rem 0.4rem',
                          borderRadius: 4,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          fontSize: '0.72rem',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={e => {
                          e.currentTarget.style.color = '#ef4444';
                          e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)';
                        }}
                        onMouseLeave={e => {
                          e.currentTarget.style.color = 'var(--text-muted)';
                          e.currentTarget.style.background = 'none';
                        }}
                      >
                        <Trash2 size={12} />
                        <span>{isEs ? 'Vaciar estantería' : 'Clear shelf'}</span>
                      </button>
                      <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>{isEs ? 'Gestionar →' : 'Manage →'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Reports Tab */}
      {activeTab === 'reports' && (
        <div className="glass-card admin-section-card" style={{ padding: '2rem', borderRadius: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShieldAlert size={20} color="#ef4444" /> {isEs ? 'Reportes pendientes de moderación' : 'Pending Content Reports'}
            </h3>

            {/* Sub-tabs: Obras, Reseñas, Comentarios, Guías, Extensiones, Usuarios */}
            <div className="admin-tabs-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', background: 'rgba(255, 255, 255, 0.05)', padding: '0.3rem', borderRadius: 10 }}>
              <button
                type="button"
                onClick={() => handleReportTabChange('media')}
                className={reportTab === 'media' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', borderRadius: 6 }}
              >
                <Ban size={14} /> {isEs ? 'Obras' : 'Media'} ({reports?.media?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => handleReportTabChange('reviews')}
                className={reportTab === 'reviews' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', borderRadius: 6 }}
              >
                <Star size={14} /> {isEs ? 'Reseñas' : 'Reviews'} ({reports?.reviews?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => handleReportTabChange('comments')}
                className={reportTab === 'comments' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', borderRadius: 6 }}
              >
                <MessageSquare size={14} /> {isEs ? 'Comentarios' : 'Comments'} ({reports?.comments?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => handleReportTabChange('lists')}
                className={reportTab === 'lists' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', borderRadius: 6 }}
              >
                <FileText size={14} /> {isEs ? 'Guías' : 'Guides'} ({reports?.lists?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => handleReportTabChange('extensions')}
                className={reportTab === 'extensions' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', borderRadius: 6 }}
              >
                <Sparkles size={14} /> {isEs ? 'Extensiones' : 'Extensions'} ({reports?.extensions?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => handleReportTabChange('users')}
                className={reportTab === 'users' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', borderRadius: 6 }}
              >
                <Users size={14} /> {isEs ? 'Usuarios' : 'Users'} ({reports?.users?.length || 0})
              </button>
            </div>
          </div>

          {/* Sub-tab 4: GUÍAS */}
          {reportTab === 'lists' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {reports?.lists && reports.lists.length > 0 ? reports.lists.map((r: any) => (
                <div key={r.id} style={{ padding: '1rem', borderRadius: 12, border: '1px solid var(--border-color)', background: 'rgba(255,255,255,0.03)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                        {r.list_title || r.title || (isEs ? 'Guía' : 'Guide')}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                        {isEs ? 'Autor:' : 'Author:'} @{r.author_username || r.creator_username || 'Unknown'} · {isEs ? 'Reportado por:' : 'Reported by:'} @{r.reporter_username || 'Unknown'}
                      </div>
                    </div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {r.created_at ? new Date(r.created_at).toLocaleDateString() : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {r.reason}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    {r.list_id && (
                      <a href={`/guide/${r.list_id}`} className="btn-secondary" style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <ExternalLink size={13} /> {isEs ? 'Ver guía' : 'View guide'}
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        try {
                          await apiClient.delete(`/admin/reports/list/${r.id}`);
                          fetchReports();
                        } catch {}
                      }}
                      style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', color: '#10b981', borderColor: 'rgba(16,185,129,0.4)' }}
                    >
                      {isEs ? 'Desestimar' : 'Dismiss'}
                    </button>
                  </div>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', border: '1px dashed var(--border-color)', borderRadius: 12 }}>
                  {isEs ? 'No hay reportes de guías pendientes.' : 'No pending guide reports.'}
                </div>
              )}
            </div>
          )}

          {/* Sub-tab 5: EXTENSIONES */}
          {reportTab === 'extensions' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {reports?.extensions && reports.extensions.length > 0 ? reports.extensions.map((r: any) => (
                <div key={r.id} style={{ padding: '1rem', borderRadius: 12, border: '1px solid var(--border-color)', background: 'rgba(255,255,255,0.03)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                        {r.extension_title || r.title || (isEs ? 'Extensión' : 'Extension')}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                        {r.guide_title ? `${r.guide_title} · ` : ''}
                        {isEs ? 'Autor:' : 'Author:'} @{r.author_username || 'Unknown'} · {isEs ? 'Reportado por:' : 'Reported by:'} @{r.reporter_username || 'Unknown'}
                      </div>
                    </div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {r.created_at ? new Date(r.created_at).toLocaleDateString() : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {r.reason}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    {r.guide_id && (
                      <a href={`/guide/${r.guide_id}`} className="btn-secondary" style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <ExternalLink size={13} /> {isEs ? 'Ver guía' : 'View guide'}
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        try {
                          await apiClient.delete(`/admin/reports/extension/${r.id}`);
                          fetchReports();
                        } catch {}
                      }}
                      style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', color: '#10b981', borderColor: 'rgba(16,185,129,0.4)' }}
                    >
                      {isEs ? 'Desestimar' : 'Dismiss'}
                    </button>
                  </div>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', border: '1px dashed var(--border-color)', borderRadius: 12 }}>
                  {isEs ? 'No hay reportes de extensiones pendientes.' : 'No pending extension reports.'}
                </div>
              )}
            </div>
          )}

          {/* Sub-tab 6: USUARIOS */}
          {reportTab === 'users' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {reports?.users && reports.users.length > 0 ? reports.users.map((r: any) => (
                <div key={r.id} style={{ padding: '1rem', borderRadius: 12, border: '1px solid var(--border-color)', background: 'rgba(255,255,255,0.03)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                        @{r.reported_username || 'Unknown'}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                        {isEs ? 'Reportado por:' : 'Reported by:'} @{r.reporter_username || 'Unknown'}
                      </div>
                    </div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {r.created_at ? new Date(r.created_at).toLocaleDateString() : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {r.reason}
                    {r.details ? <div style={{ marginTop: '0.2rem', color: 'var(--text-muted)' }}>{r.details}</div> : null}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    {r.reported_user_id && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          const newParams = new URLSearchParams(searchParams);
                          newParams.set('tab', 'users');
                          newParams.set('user', String(r.reported_user_id));
                          newParams.delete('subtab');
                          setSearchParams(newParams);
                        }}
                        style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <Users size={13} /> {isEs ? 'Gestionar usuario' : 'Manage user'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        try {
                          await apiClient.delete(`/admin/reports/users/${r.id}`);
                          fetchReports();
                        } catch {}
                      }}
                      style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', color: '#10b981', borderColor: 'rgba(16,185,129,0.4)' }}
                    >
                      {isEs ? 'Desestimar' : 'Dismiss'}
                    </button>
                  </div>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', border: '1px dashed var(--border-color)', borderRadius: 12 }}>
                  {isEs ? 'No hay reportes de usuarios pendientes.' : 'No pending user reports.'}
                </div>
              )}
            </div>
          )}

          {/* Sub-tab 1: OBRAS */}
          {reportTab === 'media' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              {/* Media Reports */}
              {reports?.media && reports.media.length > 0 ? (
                <div>
                  <h4 style={{ margin: '0 0 0.85rem', color: '#ef4444', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <ShieldAlert size={16} /> {isEs ? 'Obras reportadas' : 'Reported Media Works'} ({reports.media.length})
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {reports.media.map((r: any) => (
                      <div key={r.report_id} style={{ background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                          {r.image_url ? (
                            <img src={r.image_url} alt={r.title} style={{ width: 44, height: 60, objectFit: 'cover', borderRadius: 4 }} />
                          ) : (
                            <div style={{ width: 44, height: 60, background: 'var(--bg-tertiary)', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <FileText size={18} color="var(--text-secondary)" />
                            </div>
                          )}
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                              {r.title} <span style={{ fontSize: '0.75rem', color: 'var(--accent-primary)', textTransform: 'uppercase' }}>({r.item_type})</span>
                            </div>
                            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                              <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {r.reason}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                              ID: <code>{r.external_id}</code> • {isEs ? 'Por:' : 'By:'} @{r.reporter_username}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <button
                            onClick={() => handleBanMedia(r.item_type, r.external_id, r.title, r.reason)}
                            className="btn-primary"
                            style={{
                              background: '#ef4444',
                              borderColor: '#ef4444',
                              color: '#fff',
                              fontSize: '0.82rem',
                              padding: '0.45rem 0.85rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              '--btn-bg': '#ef4444',
                              '--btn-hover-bg': '#dc2626',
                              '--btn-glow': 'rgba(239, 68, 68, 0.35)',
                              '--btn-glow-hover': 'rgba(239, 68, 68, 0.55)',
                              boxShadow: '0 4px 14px rgba(239, 68, 68, 0.35)'
                            } as React.CSSProperties}
                          >
                            <Ban size={14} /> {isEs ? 'Banear obra' : 'Ban Media'}
                          </button>
                          {(r.item_type === 'comic' || r.item_type === 'manga') && (
                            <button
                              onClick={() => handleBanFranchiseFromReport(r)}
                              disabled={banningReportFranchiseId === r.report_id}
                              className="btn-primary"
                              style={{ background: 'var(--accent-primary)', borderColor: 'var(--accent-primary)', color: '#fff', fontSize: '0.82rem', padding: '0.45rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                            >
                              {banningReportFranchiseId === r.report_id ? <RefreshCw size={14} className="spin" /> : <Ban size={14} />}
                              {isEs ? 'Banear saga completa' : 'Ban Entire Saga'}
                            </button>
                          )}
                          <button
                            onClick={() => handleDismissMediaReport(r.report_id)}
                            className="btn-secondary"
                            style={{ fontSize: '0.82rem', padding: '0.45rem 0.85rem' }}
                          >
                            {isEs ? 'Desestimar' : 'Dismiss'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.02)', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                  {isEs ? 'No hay reportes de obras pendientes.' : 'No pending media reports.'}
                </div>
              )}

              {/* Search & Ban Sagas / Volumes / Publishers Section */}
              <div style={{ background: 'rgba(255,255,255,0.02)', padding: '1.25rem', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                <h4 style={{ margin: '0 0 0.5rem', color: 'var(--text-primary)', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Ban size={16} color="var(--accent-primary)" /> {isEs ? 'Buscar y bloquear sagas / revistas / editoriales' : 'Search & Ban Sagas / Magazines / Publishers'}
                </h4>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '0 0 1rem' }}>
                  {isEs
                    ? 'Busca por nombre (ej: "Comic Bavel", "Kairakuten", "Bunendo") para banear el ID de la saga o editorial completa y purgar todas sus entregas.'
                    : 'Search by name (e.g. "Comic Bavel", "Kairakuten", "Bunendo") to ban the entire saga or publisher ID and purge all its issues.'}
                </p>

                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                  <input
                    type="text"
                    placeholder={isEs ? 'Escribe el nombre de la saga, revista o editorial...' : 'Type saga, magazine or publisher name...'}
                    value={franchiseQuery}
                    onChange={(e) => setFranchiseQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearchFranchises()}
                    className="form-control"
                    style={{ flex: 1, padding: '0.55rem 0.85rem', fontSize: '0.88rem' }}
                  />
                  <button
                    onClick={handleSearchFranchises}
                    disabled={isSearchingFranchise || franchiseQuery.trim().length < 2}
                    className="btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.55rem 1.1rem', fontSize: '0.88rem' }}
                  >
                    {isSearchingFranchise ? <RefreshCw size={14} className="spin" /> : <Search size={14} />}
                    {isEs ? 'Buscar' : 'Search'}
                  </button>
                </div>

                {franchiseSearchFeedback && (
                  <div style={{ fontSize: '0.82rem', color: franchiseSearchFeedback.includes('éxito') || franchiseSearchFeedback.includes('Successfully') ? '#10b981' : '#f59e0b', marginBottom: '0.75rem' }}>
                    {franchiseSearchFeedback}
                  </div>
                )}

                {/* Franchise Search Results */}
                {franchiseResults.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem', maxHeight: 280, overflowY: 'auto' }}>
                    {franchiseResults.map((fr: any) => (
                      <div key={fr.target_id} style={{ background: 'rgba(0,0,0,0.2)', padding: '0.65rem 0.85rem', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          {fr.image_url ? (
                            <img src={fr.image_url} alt={fr.name} style={{ width: 32, height: 44, objectFit: 'cover', borderRadius: 4 }} />
                          ) : (
                            <div style={{ width: 32, height: 44, background: 'var(--bg-tertiary)', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <FileText size={14} color="var(--text-muted)" />
                            </div>
                          )}
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {fr.name}
                              <span style={{ fontSize: '0.72rem', background: fr.target_type === 'publisher' ? 'rgba(59,130,246,0.15)' : 'rgba(124,58,237,0.15)', color: fr.target_type === 'publisher' ? '#60a5fa' : 'var(--accent-primary)', padding: '0.1rem 0.35rem', borderRadius: 4, marginLeft: '0.4rem', textTransform: 'uppercase' }}>
                                {fr.target_type === 'volume' ? (isEs ? 'Saga / Revista' : 'Saga / Volume') : (isEs ? 'Editorial' : 'Publisher')}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                              ID: <code>{fr.target_id}</code> {fr.publisher ? `• Editorial: ${fr.publisher}` : ''} {fr.count_of_issues ? `• ${fr.count_of_issues} números` : ''}
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => handleBanFranchise(fr.target_type, fr.target_id, fr.name)}
                          className="btn-primary"
                          style={{
                            background: '#ef4444',
                            borderColor: '#ef4444',
                            color: '#fff',
                            fontSize: '0.75rem',
                            padding: '0.35rem 0.65rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            '--btn-bg': '#ef4444',
                            '--btn-hover-bg': '#dc2626',
                            '--btn-glow': 'rgba(239, 68, 68, 0.35)',
                            '--btn-glow-hover': 'rgba(239, 68, 68, 0.55)',
                            boxShadow: '0 4px 14px rgba(239, 68, 68, 0.35)'
                          } as React.CSSProperties}
                        >
                          <Ban size={12} /> {isEs ? 'Bloquear todo' : 'Block All'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Blocked Franchises / Sagas Blacklist */}
              {reports?.blocked_franchises && reports.blocked_franchises.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 0.85rem', color: 'var(--text-secondary)', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Ban size={15} color="var(--accent-primary)" /> {isEs ? 'Sagas y Editoriales Bloqueadas (Blacklist)' : 'Blocked Sagas & Publishers (Blacklist)'} ({reports.blocked_franchises.length})
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {reports.blocked_franchises.map((bf: any) => (
                      <div key={bf.id} style={{ background: 'rgba(124,58,237,0.04)', padding: '0.75rem 1rem', borderRadius: 8, border: '1px solid rgba(124,58,237,0.2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{bf.name}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--accent-primary)', marginLeft: '0.5rem' }}>
                            ({bf.target_type === 'volume' ? (isEs ? 'Saga' : 'Saga') : (isEs ? 'Editorial' : 'Publisher')} • {bf.target_id})
                          </span>
                          {bf.reason && <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{bf.reason}</div>}
                        </div>
                        <button
                          onClick={() => handleUnbanFranchise(bf.id)}
                          className="btn-secondary"
                          style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                        >
                          {isEs ? 'Desbloquear' : 'Unblock'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Blocked Media Items Blacklist */}
              {reports?.blocked_media && reports.blocked_media.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 0.85rem', color: 'var(--text-secondary)', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Ban size={15} /> {isEs ? 'Obras bloqueadas activas (blacklist)' : 'Active Blocked Media (Blacklist)'} ({reports.blocked_media.length})
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {reports.blocked_media.map((b: any) => (
                      <div key={b.id} style={{ background: 'rgba(239,68,68,0.04)', padding: '0.75rem 1rem', borderRadius: 8, border: '1px solid rgba(239,68,68,0.2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{b.title}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginLeft: '0.5rem' }}>({b.item_type} • {b.external_id})</span>
                          {b.reason && <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{b.reason}</div>}
                        </div>
                        <button
                          onClick={() => handleUnbanMedia(b.id)}
                          className="btn-secondary"
                          style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                        >
                          {isEs ? 'Desbloquear' : 'Unblock'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Lists Reports (grouped by list_id) */}
              {reports?.lists && reports.lists.length > 0 && (() => {
                const groupedLists = groupReportsByKey(reports.lists, (r) => `list-${r.list_id}`);
                return (
                  <div>
                    <h4 style={{ margin: '0 0 0.85rem', color: 'var(--text-primary)', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <FileText size={16} color="var(--accent-primary)" /> {isEs ? 'Guías reportadas' : 'Reported Guides'} ({reports.lists.length})
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {groupedLists.map(({ primary: r, entries, reportIds }) => (
                        <div key={`list-${r.list_id}`} style={{ background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                          <div style={{ flex: 1, minWidth: 260 }}>
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem', color: 'var(--text-primary)' }}>
                              <FileText size={16} color="var(--accent-primary)" />
                              <span>{r.list_title || `${isEs ? 'Guía' : 'Guide'} #${r.list_id}`}</span>
                              {r.author_username && (
                                <span style={{ fontSize: '0.8rem', color: 'var(--accent-primary)' }}>
                                  ({isEs ? 'Autor:' : 'Author:'} @{r.author_username})
                                </span>
                              )}
                              {entries.length > 1 && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.12rem 0.5rem', borderRadius: 999, background: 'rgba(239,68,68,0.16)', color: '#ef4444' }}>
                                  {entries.length} {isEs ? 'reportes' : 'reports'}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.45rem' }}>
                              {entries.map((entry) => (
                                <div key={entry.report_id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                  <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {entry.reason} • @{entry.reporter_username}
                                  {entry.created_at && <span style={{ color: 'var(--text-muted)' }}> · {formatReportDate(entry.created_at)}</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <button
                              onClick={() => navigate(`/guide/${r.list_id}`)}
                              className="btn-secondary"
                              style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                            >
                              <ExternalLink size={13} /> {isEs ? 'Ver guía' : 'View Guide'}
                            </button>
                            {r.author_id && (
                              <button
                                onClick={() => handleInspectUserFromReport(r.author_id)}
                                className="btn-secondary"
                                style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                              >
                                <UserIcon size={14} /> {isEs ? 'Ver usuario' : 'Inspect User'}
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteReportItem('list', r.list_id)}
                              className="btn-secondary"
                              style={{ color: '#ef4444', borderColor: '#ef4444', fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                            >
                              <Trash2 size={14} /> {isEs ? 'Eliminar guía' : 'Delete Guide'}
                            </button>
                            <button
                              onClick={() => handleDismissReport('list', reportIds)}
                              className="btn-secondary"
                              style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
                            >
                              {entries.length > 1 ? (isEs ? 'Desestimar todos' : 'Dismiss all') : (isEs ? 'Desestimar' : 'Dismiss')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {reports?.extensions && reports.extensions.length > 0 && (() => {
                const groupedExts = groupReportsByKey(reports.extensions, (r) => `ext-${r.extension_id}`);
                return (
                  <div>
                    <h4 style={{ margin: '0 0 0.85rem', color: 'var(--text-primary)', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <FileText size={16} color="var(--accent-primary)" /> {isEs ? 'Extensiones reportadas' : 'Reported Extensions'} ({reports.extensions.length})
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {groupedExts.map(({ primary: r, entries, reportIds }) => (
                        <div key={`ext-${r.extension_id}`} style={{ background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                          <div style={{ flex: 1, minWidth: 260 }}>
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem', color: 'var(--text-primary)' }}>
                              <span>{r.extension_title || `${isEs ? 'Extensión' : 'Extension'} #${r.extension_id}`}</span>
                              {r.guide_title && (
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                  ({isEs ? 'en' : 'in'} «{r.guide_title}»)
                                </span>
                              )}
                              {r.author_username && (
                                <span style={{ fontSize: '0.8rem', color: 'var(--accent-primary)' }}>
                                  (@{r.author_username})
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.45rem' }}>
                              {entries.map((entry) => (
                                <div key={entry.report_id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                  <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {entry.reason} • @{entry.reporter_username}
                                  {entry.created_at && <span style={{ color: 'var(--text-muted)' }}> · {formatReportDate(entry.created_at)}</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            {r.guide_id && (
                              <button
                                onClick={() => navigate(`/guide/${r.guide_id}?tab=extensions&extension=${r.extension_id}`)}
                                className="btn-secondary"
                                style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                              >
                                <ExternalLink size={13} /> {isEs ? 'Ver extensión' : 'View Extension'}
                              </button>
                            )}
                            <button
                              onClick={async () => {
                                if (!window.confirm(isEs ? '¿Eliminar esta extensión?' : 'Delete this extension?')) return;
                                await apiClient.delete(`/additions/additions/${r.extension_id}`);
                                await fetchReports();
                              }}
                              className="btn-secondary"
                              style={{ color: '#ef4444', borderColor: '#ef4444', fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                            >
                              <Trash2 size={14} /> {isEs ? 'Eliminar' : 'Delete'}
                            </button>
                            <button
                              onClick={async () => {
                                await Promise.all(reportIds.map((rid) => apiClient.delete(`/admin/reports/extension/${rid}`)));
                                await fetchReports();
                              }}
                              className="btn-secondary"
                              style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
                            >
                              {entries.length > 1 ? (isEs ? 'Desestimar todos' : 'Dismiss all') : (isEs ? 'Desestimar' : 'Dismiss')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Sub-tab 2: RESEÑAS (grouped by review_id) */}
          {reportTab === 'reviews' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {reports?.reviews && reports.reviews.length > 0 ? (() => {
                const groupedReviews = groupReportsByKey(reports.reviews, (r) => `rev-${r.review_id}`);
                return (
                  <div>
                    <h4 style={{ margin: '0 0 0.85rem', color: 'var(--text-primary)', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Star size={16} color="#f59e0b" /> {isEs ? 'Reseñas reportadas' : 'Reported Reviews'} ({reports.reviews.length})
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {groupedReviews.map(({ primary: r, entries, reportIds }) => {
                        const isGuideRev = r.review_scope === 'guide';
                        return (
                          <div key={`rev-${r.review_id}`} style={{ background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                            <div style={{ flex: 1, minWidth: 260 }}>
                              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', color: 'var(--text-primary)' }}>
                                <Star size={15} color="#f59e0b" />
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.12rem 0.5rem', borderRadius: 999, background: isGuideRev ? 'rgba(45,212,191,0.16)' : 'rgba(245,158,11,0.16)', color: isGuideRev ? '#2dd4bf' : '#f59e0b' }}>
                                  {isGuideRev ? (isEs ? 'Reseña de guía' : 'Guide Review') : (isEs ? 'Reseña de obra' : 'Media Review')}
                                </span>
                                <span>#{r.review_id}</span>
                                {typeof r.rating === 'number' && (
                                  <span style={{ fontSize: '0.78rem', color: '#f59e0b', fontWeight: 700 }}>
                                    ★ {Number(r.rating).toFixed(1)}
                                  </span>
                                )}
                                {r.author_username && (
                                  <span style={{ fontSize: '0.8rem', color: 'var(--accent-primary)' }}>
                                    ({isEs ? 'Autor:' : 'Author:'} @{r.author_username})
                                  </span>
                                )}
                                {entries.length > 1 && (
                                  <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.12rem 0.5rem', borderRadius: 999, background: 'rgba(239,68,68,0.16)', color: '#ef4444' }}>
                                    {entries.length} {isEs ? 'reportes' : 'reports'}
                                  </span>
                                )}
                              </div>
                              {(r.guide_title || (r.item_type && !isGuideRev)) && (
                                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                                  {isGuideRev
                                    ? `${isEs ? 'En guía:' : 'On guide:'} ${r.guide_title || `#${r.guide_id}`}`
                                    : `${isEs ? 'En obra:' : 'On media:'} ${String(r.item_type).toUpperCase()} · ${r.external_id}`}
                                </div>
                              )}
                              {r.review_content && (
                                <div style={{ margin: '0.4rem 0', fontSize: '0.88rem', color: 'var(--text-primary)', fontStyle: 'italic', background: 'rgba(0,0,0,0.18)', padding: '0.45rem 0.65rem', borderRadius: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                  "{r.review_content}"
                                </div>
                              )}
                              {r.media_url && (
                                <div style={{ margin: '0.35rem 0' }}>
                                  <img src={r.media_url} alt="Reported attachment" style={{ maxWidth: 180, maxHeight: 120, borderRadius: 6, border: '1px solid var(--border-color)', objectFit: 'cover' }} />
                                </div>
                              )}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem', marginTop: '0.35rem' }}>
                                {entries.map((entry) => (
                                  <div key={entry.report_id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                    <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {entry.reason} • @{entry.reporter_username}
                                    {entry.created_at && <span style={{ color: 'var(--text-muted)' }}> · {formatReportDate(entry.created_at)}</span>}
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                              {isGuideRev && r.guide_id && (
                                <button
                                  onClick={() => navigate(`/guide/${r.guide_id}?tab=reviews`)}
                                  className="btn-secondary"
                                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                >
                                  <ExternalLink size={13} /> {isEs ? 'Ir a la guía' : 'Open Guide'}
                                </button>
                              )}
                              {r.author_id && (
                                <button
                                  onClick={() => handleInspectUserFromReport(r.author_id)}
                                  className="btn-secondary"
                                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                >
                                  <UserIcon size={14} /> {isEs ? 'Ver usuario' : 'Inspect User'}
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteReportItem('review', r.review_id)}
                                className="btn-secondary"
                                style={{ color: '#ef4444', borderColor: '#ef4444', fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                              >
                                <Trash2 size={14} /> {isEs ? 'Eliminar reseña' : 'Delete Review'}
                              </button>
                              <button
                                onClick={() => handleDismissReport('review', reportIds)}
                                className="btn-secondary"
                                style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
                              >
                                {entries.length > 1 ? (isEs ? 'Desestimar todos' : 'Dismiss all') : (isEs ? 'Desestimar' : 'Dismiss')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })() : (
                <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.02)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                  <Star size={28} color="#f59e0b" style={{ marginBottom: '0.5rem', opacity: 0.8 }} />
                  <div>{isEs ? 'No hay reseñas reportadas pendientes.' : 'No pending review reports.'}</div>
                </div>
              )}
            </div>
          )}

          {/* Sub-tab 3: COMENTARIOS Y RESPUESTAS (grouped by type + comment_id) */}
          {reportTab === 'comments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {reports?.comments && reports.comments.length > 0 ? (() => {
                const groupedComments = groupReportsByKey(reports.comments, (r) => `${r.comment_type}-${r.comment_id}`);
                return (
                  <div>
                    <h4 style={{ margin: '0 0 0.85rem', color: 'var(--text-primary)', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <MessageSquare size={16} color="var(--accent-primary)" /> {isEs ? 'Comentarios y respuestas reportados' : 'Reported Comments & Replies'} ({reports.comments.length})
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {groupedComments.map(({ primary: r, entries, reportIds }) => {
                        const isActivity = r.comment_type === 'activity';
                        const isMedia = r.comment_type === 'media_comment' || r.comment_type === 'media_reply';
                        const isGuide = r.comment_type === 'guide';
                        const actionType = isActivity ? 'activity_comment' : isMedia ? 'media_comment' : 'comment';
                        const typeLabel = isActivity
                          ? (r.is_reply ? (isEs ? 'Respuesta social' : 'Social Reply') : (isEs ? 'Comentario social' : 'Social Comment'))
                          : isMedia
                            ? (r.is_reply ? (isEs ? 'Respuesta en obra' : 'Media Reply') : (isEs ? 'Comentario en obra' : 'Media Comment'))
                            : (r.is_reply ? (isEs ? 'Respuesta en guía' : 'Guide Reply') : (isEs ? 'Comentario de guía' : 'Guide Comment'));
                        const badgeColor = isActivity ? '#60a5fa' : isMedia ? '#f59e0b' : '#2dd4bf';
                        const badgeBg = isActivity ? 'rgba(96,165,250,0.16)' : isMedia ? 'rgba(245,158,11,0.16)' : 'rgba(45,212,191,0.16)';

                        return (
                          <div key={`${r.comment_type}-${r.comment_id}`} style={{ background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                            <div style={{ flex: 1, minWidth: 260 }}>
                              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', color: 'var(--text-primary)' }}>
                                <MessageSquare size={15} color={badgeColor} />
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.12rem 0.5rem', borderRadius: 999, background: badgeBg, color: badgeColor }}>
                                  {typeLabel}
                                </span>
                                <span>#{r.comment_id}</span>
                                {r.author_username && (
                                  <span style={{ fontSize: '0.8rem', color: 'var(--accent-primary)' }}>
                                    ({isEs ? 'Autor:' : 'Author:'} @{r.author_username})
                                  </span>
                                )}
                                {entries.length > 1 && (
                                  <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.12rem 0.5rem', borderRadius: 999, background: 'rgba(239,68,68,0.16)', color: '#ef4444' }}>
                                    {entries.length} {isEs ? 'reportes' : 'reports'}
                                  </span>
                                )}
                              </div>
                              {(isGuide && (r.guide_title || r.list_id)) && (
                                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                                  {isEs ? 'En guía:' : 'On guide:'} {r.guide_title || `#${r.list_id}`}
                                </div>
                              )}
                              {isMedia && r.item_type && (
                                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                                  {isEs ? 'En obra:' : 'On media:'} {String(r.item_type).toUpperCase()} · {r.external_id}
                                </div>
                              )}
                              {r.comment_content && (
                                <div style={{ margin: '0.4rem 0', fontSize: '0.88rem', color: 'var(--text-primary)', fontStyle: 'italic', background: 'rgba(0,0,0,0.18)', padding: '0.45rem 0.65rem', borderRadius: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                  "{r.comment_content}"
                                </div>
                              )}
                              {r.media_url && (
                                <div style={{ margin: '0.35rem 0' }}>
                                  <img src={r.media_url} alt="Reported attachment" style={{ maxWidth: 180, maxHeight: 120, borderRadius: 6, border: '1px solid var(--border-color)', objectFit: 'cover' }} />
                                </div>
                              )}
                              {r.audio_url && (
                                <div style={{ margin: '0.35rem 0' }}>
                                  <audio controls src={r.audio_url} style={{ height: 32, maxWidth: '100%' }} />
                                </div>
                              )}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem', marginTop: '0.35rem' }}>
                                {entries.map((entry) => (
                                  <div key={entry.report_id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                    <strong>{isEs ? 'Motivo:' : 'Reason:'}</strong> {entry.reason} • @{entry.reporter_username}
                                    {entry.created_at && <span style={{ color: 'var(--text-muted)' }}> · {formatReportDate(entry.created_at)}</span>}
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                              {isGuide && r.list_id && (
                                <button
                                  onClick={() => navigate(`/guide/${r.list_id}?tab=comments`)}
                                  className="btn-secondary"
                                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                >
                                  <ExternalLink size={13} /> {isEs ? 'Ir a la guía' : 'Open Guide'}
                                </button>
                              )}
                              {r.author_id && (
                                <button
                                  onClick={() => handleInspectUserFromReport(r.author_id)}
                                  className="btn-secondary"
                                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                >
                                  <UserIcon size={14} /> {isEs ? 'Ver usuario' : 'Inspect User'}
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteReportItem(actionType, r.comment_id)}
                                className="btn-secondary"
                                style={{ color: '#ef4444', borderColor: '#ef4444', fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                              >
                                <Trash2 size={14} /> {isEs ? 'Eliminar comentario' : 'Delete Comment'}
                              </button>
                              <button
                                onClick={() => handleDismissReport(actionType, reportIds)}
                                className="btn-secondary"
                                style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
                              >
                                {entries.length > 1 ? (isEs ? 'Desestimar todos' : 'Dismiss all') : (isEs ? 'Desestimar' : 'Dismiss')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })() : (
                <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.02)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                  <MessageSquare size={28} color="var(--accent-primary)" style={{ marginBottom: '0.5rem', opacity: 0.8 }} />
                  <div>{isEs ? 'No hay comentarios ni respuestas reportados pendientes.' : 'No pending reported comments or replies.'}</div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Audit Log Tab */}
      {activeTab === 'audit' && (
        <div className="glass-card" style={{ padding: '1.5rem', borderRadius: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
              <History size={20} color="var(--accent-primary)" /> {isEs ? 'Registro de moderación' : 'Moderation Audit Log'}
            </h3>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                value={auditActionFilter}
                onChange={(e) => {
                  setAuditActionFilter(e.target.value);
                  fetchAuditLogs(e.target.value);
                }}
                className="input-field"
                style={{ fontSize: '0.82rem', padding: '0.4rem 0.65rem' }}
              >
                <option value="">{isEs ? 'Todas las acciones' : 'All actions'}</option>
                <option value="grant_pro">{isEs ? 'Regalar plan' : 'Grant plan'}</option>
                <option value="revoke_pro">{isEs ? 'Revocar plan' : 'Revoke plan'}</option>
                <option value="toggle_vip">{isEs ? 'Cambio VIP' : 'VIP toggle'}</option>
                <option value="warn_user">{isEs ? 'Advertencias' : 'Warnings'}</option>
                <option value="clear_warning">{isEs ? 'Advertencias quitadas' : 'Cleared warnings'}</option>
                <option value="suspend_user">{isEs ? 'Suspensiones' : 'Suspensions'}</option>
                <option value="unsuspend_user">{isEs ? 'Reactivaciones' : 'Unsuspensions'}</option>
                <option value="delete_list">{isEs ? 'Guías eliminadas' : 'Deleted guides'}</option>
                <option value="delete_comment">{isEs ? 'Comentarios guía eliminados' : 'Deleted guide comments'}</option>
                <option value="delete_activity_comment">{isEs ? 'Comentarios social eliminados' : 'Deleted social comments'}</option>
                <option value="clear_cache">{isEs ? 'Limpieza de caché' : 'Cache cleared'}</option>
              </select>
              <button
                type="button"
                onClick={() => fetchAuditLogs(auditActionFilter)}
                disabled={auditLoading}
                className="btn-secondary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}
              >
                <RefreshCw size={14} className={auditLoading ? 'spin' : ''} /> {isEs ? 'Actualizar' : 'Refresh'}
              </button>
            </div>
          </div>

          {auditLoading && auditLogs.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
              <RefreshCw size={22} className="spin" />
            </div>
          ) : auditLogs.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.02)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
              {isEs ? 'Aún no hay acciones registradas.' : 'No moderation actions logged yet.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {auditLogs.map((log: any) => (
                <div
                  key={log.id}
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 8,
                    padding: '0.75rem 1rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.6rem'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.86rem' }}>
                      <span style={{ fontWeight: 700, padding: '0.12rem 0.5rem', borderRadius: 999, fontSize: '0.72rem', background: 'rgba(124,58,237,0.16)', color: 'var(--accent-primary)' }}>
                        {log.action}
                      </span>
                      <strong style={{ color: 'var(--text-primary)' }}>{log.target_label || `${log.target_type || ''} #${log.target_id || ''}`}</strong>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {isEs ? 'por' : 'by'} @{log.admin_username}
                      </span>
                    </div>
                    {log.details && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        {log.details}
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {formatReportDate(log.created_at)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* External APIs Health & Webhooks Tab */}
      {activeTab === 'health' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="glass-card" style={{ padding: '1.5rem', borderRadius: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
              <div>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
                  <Activity size={20} color="#10b981" /> {isEs ? 'Salud de APIs externas' : 'External APIs Health'}
                </h3>
                {apiHealth?.checked_at && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    {isEs ? 'Última comprobación:' : 'Last checked:'} {formatReportDate(apiHealth.checked_at)}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleClearCaches}
                  disabled={cacheClearing}
                  className="btn-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}
                >
                  <Trash2 size={14} /> {cacheClearing ? (isEs ? 'Limpiando...' : 'Clearing...') : (isEs ? 'Limpiar caché Explore' : 'Clear Explore Cache')}
                </button>
                <button
                  type="button"
                  onClick={fetchApiHealth}
                  disabled={healthLoading}
                  className="btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}
                >
                  <RefreshCw size={14} className={healthLoading ? 'spin' : ''} /> {healthLoading ? (isEs ? 'Probando...' : 'Probing...') : (isEs ? 'Probar todas las APIs' : 'Probe All APIs')}
                </button>
              </div>
            </div>

            {cacheFeedback && (
              <div style={{ fontSize: '0.82rem', color: '#10b981', marginBottom: '1rem' }}>
                {cacheFeedback}
              </div>
            )}

            {healthLoading && !apiHealth ? (
              <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                <RefreshCw size={24} className="spin" style={{ marginBottom: '0.5rem' }} />
                <div>{isEs ? 'Comprobando conectividad con todas las APIs de Pathd...' : 'Probing all Pathd external APIs...'}</div>
              </div>
            ) : apiHealth?.apis ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '0.75rem' }}>
                {apiHealth.apis.map((api: any) => {
                  const statusColor =
                    api.status === 'ok'
                      ? '#10b981'
                      : api.status === 'degraded'
                        ? '#f59e0b'
                        : api.status === 'unconfigured'
                          ? '#94a3b8'
                          : '#ef4444';
                  const statusLabel =
                    api.status === 'ok'
                      ? 'OK'
                      : api.status === 'degraded'
                        ? (isEs ? 'Lento' : 'Slow')
                        : api.status === 'unconfigured'
                          ? (isEs ? 'Sin config.' : 'Unconfigured')
                          : 'Error';
                  return (
                    <div
                      key={api.name}
                      style={{
                        background: 'rgba(255,255,255,0.03)',
                        border: `1px solid ${api.status === 'error' ? 'rgba(239,68,68,0.4)' : 'var(--border-color)'}`,
                        borderRadius: 10,
                        padding: '0.85rem 1rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{api.name}</strong>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: 999, background: `${statusColor}22`, color: statusColor }}>
                          {statusLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {api.category} {api.latency_ms !== null ? `· ${api.latency_ms} ms` : ''} {api.http_status ? `· HTTP ${api.http_status}` : ''}
                      </div>
                      {api.detail && api.detail !== 'OK' && (
                        <div style={{ fontSize: '0.76rem', color: statusColor, overflowWrap: 'anywhere' }}>
                          {api.detail}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Recent Dodo Payments Webhooks */}
          <div className="glass-card" style={{ padding: '1.5rem', borderRadius: 16 }}>
            <h4 style={{ margin: '0 0 1rem', fontSize: '1rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Clock size={16} color="var(--accent-primary)" /> {isEs ? 'Últimos webhooks de Dodo Payments' : 'Recent Dodo Payments Webhooks'}
            </h4>
            {apiHealth?.webhooks && apiHealth.webhooks.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {apiHealth.webhooks.map((w: any) => {
                  const wColor = w.status === 'ok' ? '#10b981' : w.status === 'ignored' ? '#f59e0b' : '#ef4444';
                  return (
                    <div
                      key={w.id}
                      style={{
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 8,
                        padding: '0.65rem 0.9rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.5rem'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.84rem' }}>
                          <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '0.1rem 0.45rem', borderRadius: 999, background: `${wColor}22`, color: wColor, textTransform: 'uppercase' }}>
                            {w.status}
                          </span>
                          <code style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>{w.event_type}</code>
                          {w.username && <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>@{w.username}</span>}
                          {w.plan_tier && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({w.plan_tier})</span>}
                        </div>
                        {w.detail && (
                          <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                            {w.detail}
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {formatReportDate(w.created_at)}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.02)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                {isEs ? 'Aún no hay webhooks registrados.' : 'No webhook events recorded yet.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* User Actions Modal */}
      {selectedUser && (
        <div
          className="admin-user-modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '1rem'
          }}
        >
          <div
            className="glass-card admin-user-modal-content"
            style={{
              width: '100%',
              maxWidth: 600,
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: 20,
              padding: '2rem',
              position: 'relative'
            }}
          >
            {/* Close Button */}
            <button
              onClick={handleCloseUserModal}
              style={{ position: 'absolute', top: 18, right: 18, background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
            >
              <X size={22} />
            </button>

            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1.25rem', paddingRight: '2.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                {selectedUser.photo_url ? (
                  <img src={selectedUser.photo_url} alt={selectedUser.username} style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: '1.4rem' }}>
                    {selectedUser.username.charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {selectedUser.username}
                    {selectedUser.is_admin && <span style={{ fontSize: '0.7rem', background: '#ef4444', color: 'white', padding: '0.1rem 0.4rem', borderRadius: 4 }}>ADMIN</span>}
                    {selectedUser.is_vip && <span style={{ fontSize: '0.7rem', background: 'linear-gradient(135deg, #8b5cf6, #6d28d9)', color: 'white', padding: '0.1rem 0.4rem', borderRadius: 4 }}>VIP</span>}
                    {selectedUser.is_pro && (
                      <span style={{ fontSize: '0.7rem', background: selectedUser.is_pro_cancelled ? 'rgba(239, 68, 68, 0.15)' : 'linear-gradient(135deg, #f59e0b, #d97706)', color: selectedUser.is_pro_cancelled ? '#ef4444' : 'white', border: selectedUser.is_pro_cancelled ? '1px solid rgba(239, 68, 68, 0.3)' : 'none', padding: '0.15rem 0.45rem', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Crown size={12} /> {selectedUser.is_pro_cancelled ? (isEs ? 'PREMIUM (CANCELADO)' : 'PREMIUM (CANCELLED)') : 'PREMIUM'}
                      </span>
                    )}
                  </h2>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                    <span>{selectedUser.email}</span>
                    <span>•</span>
                    <span>ID #{selectedUser.id}</span>
                  </div>

                  {selectedUser.is_pro && (
                    <div style={{ marginTop: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          padding: '0.2rem 0.6rem',
                          borderRadius: '6px',
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          background: selectedUser.is_pro_cancelled ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                          color: selectedUser.is_pro_cancelled ? '#ef4444' : '#f59e0b',
                          border: selectedUser.is_pro_cancelled ? '1px solid rgba(239, 68, 68, 0.25)' : '1px solid rgba(245, 158, 11, 0.25)'
                        }}
                      >
                        <Clock size={12} />
                        {selectedUser.is_vip || selectedUser.is_admin
                          ? (isEs ? 'Vitalicio (sin renovación)' : 'Lifetime (no renewal)')
                          : selectedUser.is_pro_cancelled
                          ? (isEs
                              ? `Acceso vigente hasta: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Fin de ciclo'}`
                              : `Access active until: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Cycle end'}`)
                          : !selectedUser.has_active_subscription
                          ? (isEs
                              ? `Regalo vigente hasta: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Sin fecha'}`
                              : `Gift active until: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'No date'}`)
                          : (isEs
                              ? `Próxima renovación: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Activa (ciclo mensual)'}`
                              : `Next renewal: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Active (monthly cycle)'}`)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <a
                href={`/user/${encodeURIComponent(selectedUser.username)}`}
                target={typeof window !== 'undefined' && window.innerWidth <= 768 ? undefined : '_blank'}
                rel={typeof window !== 'undefined' && window.innerWidth <= 768 ? undefined : 'noopener noreferrer'}
                className="btn-secondary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.82rem',
                  padding: '0.45rem 0.9rem',
                  textDecoration: 'none',
                  borderRadius: '8px'
                }}
              >
                <ExternalLink size={14} />
                {isEs ? 'Ver perfil' : 'View Profile'}
              </a>
            </div>

            {/* Feedback Alert */}
            {modalFeedback && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.75rem 1rem',
                  borderRadius: 10,
                  fontSize: '0.9rem',
                  marginBottom: '1.25rem',
                  background: modalFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                  color: modalFeedback.type === 'success' ? '#10b981' : '#ef4444',
                  border: `1px solid ${modalFeedback.type === 'success' ? '#10b981' : '#ef4444'}`
                }}
              >
                {modalFeedback.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
                <span>{modalFeedback.text}</span>
              </div>
            )}

            {/* Action Sections */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              
              {/* Action 0: Reasignar ID de Usuario */}
              <div style={{ background: 'rgba(124, 58, 237, 0.08)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid rgba(124, 58, 237, 0.3)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--accent-primary)', marginBottom: '0.3rem' }}>
                  <Sparkles size={16} /> {isEs ? 'Reasignar ID de usuario' : 'Reassign User ID'}
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
                  {isEs 
                    ? 'Reasigna el ID numérico de este usuario. Todas sus guías creadas, biblioteca, favoritos y progreso se actualizarán en cascada sin pérdida de datos.' 
                    : 'Reassign this user’s numeric ID. All relational guides, library, favorites and progress will be safely remapped in cascade.'}
                </div>

                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1 }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>ID:</span>
                    <input
                      type="number"
                      min={1}
                      value={newUserIdInput}
                      onChange={e => setNewUserIdInput(e.target.value)}
                      className="input-field"
                      style={{ width: '100%', padding: '0.45rem 0.8rem', fontSize: '0.85rem' }}
                      placeholder="Nuevo ID..."
                    />
                  </div>

                  <button
                    type="button"
                    disabled={actionLoading || !newUserIdInput || Number(newUserIdInput) === selectedUser.id}
                    onClick={handleChangeUserId}
                    className="btn-primary"
                    style={{ fontSize: '0.85rem', padding: '0.45rem 1.25rem', whiteSpace: 'nowrap' }}
                  >
                    {isEs ? 'Guardar ID' : 'Save ID'}
                  </button>
                </div>
              </div>

              {/* Action 0.5: Cambiar Nombre de Usuario */}
              <div style={{ background: 'rgba(59, 130, 246, 0.08)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid rgba(59, 130, 246, 0.3)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#60a5fa', marginBottom: '0.3rem' }}>
                  <UserIcon size={16} /> {isEs ? 'Cambiar nombre de usuario' : 'Change Username'}
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
                  {isEs 
                    ? 'Modifica el nombre de usuario de la cuenta. Debe tener entre 3 y 30 caracteres alfanuméricos (sin espacios).' 
                    : 'Modify account username. Must be between 3 and 30 alphanumeric characters (no spaces).'}
                </div>

                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1 }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>@</span>
                    <input
                      type="text"
                      value={newUsernameInput}
                      onChange={e => setNewUsernameInput(e.target.value)}
                      className="input-field"
                      style={{ width: '100%', padding: '0.45rem 0.8rem', fontSize: '0.85rem' }}
                      placeholder={isEs ? 'Nuevo nombre de usuario...' : 'New username...'}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={actionLoading || !newUsernameInput.trim() || newUsernameInput.trim() === selectedUser.username}
                    onClick={handleChangeUsername}
                    className="btn-primary"
                    style={{
                      fontSize: '0.85rem',
                      padding: '0.45rem 1.25rem',
                      whiteSpace: 'nowrap',
                      background: '#3b82f6',
                      borderColor: '#3b82f6',
                      color: '#ffffff',
                      '--btn-bg': '#3b82f6',
                      '--btn-hover-bg': '#2563eb',
                      '--btn-glow': 'rgba(59, 130, 246, 0.35)',
                      '--btn-glow-hover': 'rgba(59, 130, 246, 0.55)',
                      boxShadow: '0 4px 14px rgba(59, 130, 246, 0.35)'
                    } as React.CSSProperties}
                  >
                    {isEs ? 'Guardar nombre' : 'Save Username'}
                  </button>
                </div>
              </div>

              {/* Action 1: VIP Toggle (Disabled on Admins) */}
              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: selectedUser.is_admin ? 0.6 : 1 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#a78bfa' }}>
                    <Crown size={16} /> {isEs ? 'Estatus VIP' : 'VIP Status'}
                  </div>

                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {selectedUser.is_admin
                      ? (isEs ? 'Los administradores ya poseen todos los beneficios y no requieren VIP.' : 'Admins already possess all perks and do not need VIP.')
                      : (isEs ? 'Habilita todas las funciones Premium gratis. Insignia VIP visible solo para Admins y VIPs.' : 'Unlocks all Premium features for free. VIP badge visible only to Admins & VIPs.')}
                  </div>
                </div>

                {!selectedUser.is_admin && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleToggleVip}
                    className={selectedUser.is_vip ? 'btn-secondary' : 'btn-primary'}
                    style={{
                      background: selectedUser.is_vip ? 'rgba(239, 68, 68, 0.15)' : 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
                      color: selectedUser.is_vip ? '#ef4444' : 'white',
                      borderColor: selectedUser.is_vip ? '#ef4444' : 'transparent',
                      fontSize: '0.85rem',
                      padding: '0.45rem 1rem',
                      flexShrink: 0,
                      ...(!selectedUser.is_vip ? {
                        '--btn-glow': 'rgba(139, 92, 246, 0.35)',
                        '--btn-glow-hover': 'rgba(139, 92, 246, 0.55)',
                        boxShadow: '0 4px 14px rgba(139, 92, 246, 0.35)'
                      } : {
                        boxShadow: 'none'
                      })
                    } as React.CSSProperties}
                  >
                    {selectedUser.is_vip ? (isEs ? 'Quitar VIP' : 'Otorgar VIP') : (isEs ? 'Otorgar VIP' : 'Grant VIP')}
                  </button>
                )}
              </div>

              {/* Action 2: Regalar Premium con input numérico manual */}
              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid var(--border-color)', opacity: (selectedUser.is_admin || selectedUser.is_vip) ? 0.7 : 1 }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#f59e0b', marginBottom: '0.3rem' }}>
                  <Gift size={16} /> {isEs ? 'Regalar suscripción Premium' : 'Gift Premium Access'}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: (!selectedUser.is_admin && !selectedUser.is_vip) ? '0.75rem' : '0' }}>
                  {selectedUser.is_admin
                    ? (isEs ? 'Los administradores ya poseen todos los beneficios de Premium de forma permanente.' : 'Admins already possess all Premium perks permanently.')
                    : selectedUser.is_vip
                    ? (isEs ? 'Los usuarios VIP ya poseen todos los beneficios de Premium de forma gratuita.' : 'VIP users already possess all Premium perks for free.')
                    : selectedUser.pro_expires_at
                    ? (isEs ? `Actualmente tiene Premium hasta el ${new Date(selectedUser.pro_expires_at).toLocaleDateString()}` : `Currently has Premium until ${new Date(selectedUser.pro_expires_at).toLocaleDateString()}`)
                    : (isEs ? 'Ingresa la cantidad exacta de meses que deseas otorgar:' : 'Enter the exact amount of months you want to gift:')}
                </div>

                {!selectedUser.is_admin && !selectedUser.is_vip && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {/* Plan Tier Selector */}
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600, marginRight: '0.15rem' }}>
                        {isEs ? 'Plan:' : 'Plan:'}
                      </span>
                      {([
                        { id: 'premium' as const, label: 'Premium', color: '#f59e0b' },
                        { id: 'streaming' as const, label: 'Streaming', color: 'var(--color-movie, #10b981)' },
                        { id: 'reading' as const, label: isEs ? 'Lectura' : 'Reading', color: 'var(--color-manga, #ec4899)' },
                      ]).map((tier) => (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => setGiftPlanTier(tier.id)}
                          style={{
                            background: giftPlanTier === tier.id ? `${tier.color}25` : 'rgba(255, 255, 255, 0.05)',
                            border: giftPlanTier === tier.id ? `1px solid ${tier.color}` : '1px solid var(--border-color)',
                            color: giftPlanTier === tier.id ? tier.color : 'var(--text-secondary)',
                            borderRadius: 6,
                            padding: '0.28rem 0.65rem',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          {tier.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      {/* Preset quick buttons */}
                      <div style={{ display: 'flex', gap: '0.35rem' }}>
                        {[1, 3, 6, 12].map(m => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setGiftMonths(m)}
                            style={{
                              background: giftMonths === m ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                              border: giftMonths === m ? '1px solid #f59e0b' : '1px solid var(--border-color)',
                              color: giftMonths === m ? '#f59e0b' : 'var(--text-secondary)',
                              borderRadius: 6,
                              padding: '0.3rem 0.6rem',
                              fontSize: '0.8rem',
                              cursor: 'pointer'
                            }}
                          >
                            {m}m
                          </button>
                        ))}
                    </div>

                    {/* Manual input */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 140 }}>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={giftMonths}
                        onChange={e => setGiftMonths(Math.max(1, parseInt(e.target.value) || 1))}
                        className="input-field"
                        style={{ width: '70px', padding: '0.4rem 0.6rem', fontSize: '0.85rem', textAlign: 'center' }}
                      />
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{isEs ? 'meses' : 'months'}</span>
                    </div>

                    <button
                      type="button"
                      disabled={actionLoading || giftMonths <= 0}
                      onClick={handleGiftPro}
                      className="btn-primary"
                      style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)', fontSize: '0.85rem', padding: '0.45rem 1.2rem', whiteSpace: 'nowrap' }}
                    >
                      {isEs ? 'Regalar' : 'Gift Pro'}
                    </button>
                    </div>
                  </div>
                )}
              </div>


              {/* Action 2.5: Gestión de Suscripción Premium del Usuario (Solo si tiene Pro y no es Admin ni VIP) */}
              {selectedUser.is_pro && !selectedUser.is_admin && !selectedUser.is_vip && (
                <div style={{ background: selectedUser.is_pro_cancelled ? 'rgba(245, 158, 11, 0.04)' : 'rgba(239, 68, 68, 0.04)', padding: '1rem 1.25rem', borderRadius: 12, border: selectedUser.is_pro_cancelled ? '1px solid rgba(245, 158, 11, 0.25)' : '1px solid rgba(239, 68, 68, 0.25)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: selectedUser.is_pro_cancelled ? '#f59e0b' : !selectedUser.has_active_subscription ? '#f59e0b' : '#ef4444' }}>
                      <Crown size={16} />
                      {selectedUser.is_pro_cancelled
                        ? (isEs ? 'Renovación de suscripción cancelada' : 'Subscription Renewal Cancelled')
                        : !selectedUser.has_active_subscription
                        ? (isEs ? 'Premium por regalo activo' : 'Gifted Premium active')
                        : (isEs ? 'Suscripción Premium activa' : 'Active Premium Subscription')}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      {selectedUser.is_pro_cancelled
                        ? (isEs
                          ? `El usuario canceló la renovación automática. Mantiene acceso Premium hasta el fin de ciclo${selectedUser.pro_expires_at ? ` (${new Date(selectedUser.pro_expires_at).toLocaleDateString()})` : ''} y no se cobrará de nuevo.`
                          : `User cancelled auto-renewal. Premium access remains active until the end of their period${selectedUser.pro_expires_at ? ` (${new Date(selectedUser.pro_expires_at).toLocaleDateString()})` : ''} without future charges.`)
                        : !selectedUser.has_active_subscription
                        ? (isEs
                          ? `Acceso Premium por regalo sin renovación automática. Vence el ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Sin fecha'}. Puedes revocar el acceso de inmediato si lo necesitas.`
                          : `Gifted Premium access without auto-renewal. Expires on ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'No date'}. You can revoke access immediately if needed.`)
                        : (isEs
                          ? `Suscripción recurrente activa. Próxima fecha de cobro / renovación: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Pendiente de sincronizar'}. Puedes cancelar la renovación automática o revocar el acceso de inmediato.`
                          : `Active subscription. Next billing / renewal date: ${selectedUser.pro_expires_at ? new Date(selectedUser.pro_expires_at).toLocaleDateString() : 'Pending sync'}. You can cancel auto-renewal or revoke access immediately.`)}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {selectedUser.has_active_subscription && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleSyncUserSubscription}
                        className="btn-secondary"
                        style={{ fontSize: '0.8rem', padding: '0.4rem 0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                        title={isEs ? 'Consultar estado real en Dodo Payments' : 'Check real status in Dodo Payments'}
                      >
                        <RefreshCw size={13} className={actionLoading ? 'animate-spin' : ''} /> {isEs ? 'Sincronizar Dodo' : 'Sync Dodo'}
                      </button>
                    )}

                    {selectedUser.has_active_subscription && !selectedUser.is_pro_cancelled && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleCancelUserSubscription}
                        className="btn-secondary"
                        style={{ color: '#f59e0b', borderColor: '#f59e0b', fontSize: '0.8rem', padding: '0.4rem 0.8rem' }}
                      >
                        {isEs ? 'Cancelar renovación' : 'Cancel Renewal'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleRevokeUserPro}
                      className="btn-secondary"
                      style={{ color: '#ef4444', borderColor: '#ef4444', fontSize: '0.8rem', padding: '0.4rem 0.8rem' }}
                    >
                      {isEs ? 'Revocar Inmediato' : 'Revoke Immediately'}
                    </button>
                  </div>
                </div>
              )}

              {/* Action 3: Enviar Alerta / Advertencia */}
              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#f59e0b', marginBottom: '0.3rem' }}>
                  <AlertTriangle size={16} /> {isEs ? 'Enviar alerta de moderación' : 'Send Moderation Warning'}
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
                  {isEs ? 'Muestra un banner destacado en el perfil del usuario advirtiéndole sobre alguna infracción.' : 'Displays a prominent warning banner on the user’s profile.'}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <textarea
                    rows={2}
                    placeholder={isEs ? 'Escribe el motivo del aviso (ej: Por favor respeta las normas en los comentarios)...' : 'Write the warning notice reason...'}
                    value={warningMessage}
                    onChange={e => setWarningMessage(e.target.value)}
                    className="input-field"
                    style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', fontSize: '0.85rem' }}
                  />

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {selectedUser.admin_warning && (
                      <button
                        type="button"
                        disabled={actionLoading || selectedUser.is_admin}
                        onClick={handleClearWarning}
                        className="btn-secondary"
                        style={{ fontSize: '0.85rem', padding: '0.4rem 1rem', color: '#10b981', borderColor: 'rgba(16, 185, 129, 0.5)' }}
                      >
                        {isEs ? 'Quitar Advertencia' : 'Clear Warning'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionLoading || !warningMessage.trim() || selectedUser.is_admin}
                      onClick={handleSendWarning}
                      className="btn-secondary"
                      style={{ fontSize: '0.85rem', padding: '0.4rem 1rem', color: '#f59e0b', borderColor: '#f59e0b' }}
                    >
                      {isEs ? 'Enviar Advertencia' : 'Send Warning'}
                    </button>
                  </div>

                  {/* Warning History */}
                  <div style={{ marginTop: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid var(--border-color)' }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.45rem' }}>
                      {isEs ? 'Historial de advertencias' : 'Warning History'}
                    </div>
                    {loadingWarnings ? (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {isEs ? 'Cargando historial...' : 'Loading history...'}
                      </div>
                    ) : userWarnings.length === 0 ? (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {isEs ? 'Sin advertencias previas.' : 'No previous warnings.'}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '160px', overflowY: 'auto', paddingRight: '0.25rem' }}>
                        {userWarnings.map((w) => {
                          const isClear = w.action === 'clear_warning';
                          const dateStr = w.created_at
                            ? new Date(w.created_at).toLocaleString(isEs ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                            : '';
                          return (
                            <div
                              key={w.id}
                              style={{
                                fontSize: '0.76rem',
                                padding: '0.45rem 0.6rem',
                                borderRadius: 8,
                                background: isClear ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                                border: `1px solid ${isClear ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.25)'}`,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.2rem',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 700, color: isClear ? '#10b981' : '#f59e0b' }}>
                                  {isClear ? (isEs ? 'Quitada' : 'Cleared') : (isEs ? 'Enviada' : 'Sent')}
                                  {w.admin_username ? ` · @${w.admin_username}` : ''}
                                </span>
                                <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>{dateStr}</span>
                              </div>
                              {w.details && (
                                <div style={{ color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                                  {w.details}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Action 4: Suspender con duración manual flexible */}
              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#ef4444', marginBottom: '0.3rem' }}>
                  <Ban size={16} /> {isEs ? 'Suspensión de cuenta' : 'Account Suspension'}
                </div>

                {selectedUser.is_suspended ? (
                  <div>
                    <div style={{ fontSize: '0.85rem', color: '#ef4444', margin: '0.5rem 0' }}>
                      <strong>{isEs ? 'Actualmente suspendido' : 'Currently suspended'}</strong>
                      {(() => {
                        if (!selectedUser.suspended_until) return ` (${isEs ? 'Permanente' : 'Permanent'})`;
                        const endDate = parseUtcDate(selectedUser.suspended_until);
                        if (!endDate) return '';
                        return isEs
                          ? ` (Hasta el ${endDate.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${endDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false })} hs)`
                          : ` (Until ${endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} ${endDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })})`;
                      })()}
                      {selectedUser.suspension_reason && <div style={{ marginTop: '0.2rem', color: 'var(--text-secondary)' }}>{isEs ? 'Motivo:' : 'Reason:'} {selectedUser.suspension_reason}</div>}
                    </div>

                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleUnsuspendUser}
                      className="btn-primary"
                      style={{
                        background: '#10b981',
                        fontSize: '0.85rem',
                        padding: '0.45rem 1.2rem',
                        marginTop: '0.5rem',
                        '--btn-bg': '#10b981',
                        '--btn-hover-bg': '#059669',
                        '--btn-glow': 'rgba(16, 185, 129, 0.35)',
                        '--btn-glow-hover': 'rgba(16, 185, 129, 0.55)',
                        boxShadow: '0 4px 14px rgba(16, 185, 129, 0.35)'
                      } as React.CSSProperties}
                    >
                      {isEs ? 'Levantar suspensión' : 'Remove Suspension'}
                    </button>
                  </div>
                ) : (
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
                      {isEs ? 'Configura la duración exacta a mano o aplica una sanción permanente:' : 'Set custom duration manually or apply permanent suspension:'}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      {/* Duration selector */}
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        {suspensionUnit !== 'permanent' && (
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={suspensionValue}
                            onChange={e => setSuspensionValue(Math.max(1, parseInt(e.target.value) || 1))}
                            className="input-field"
                            style={{ width: '80px', padding: '0.45rem 0.6rem', fontSize: '0.85rem', textAlign: 'center' }}
                          />
                        )}

                        <select
                          value={suspensionUnit}
                          onChange={e => setSuspensionUnit(e.target.value as any)}
                          className="input-field"
                          style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem', flex: 1, minWidth: 140 }}
                        >
                          <option value="hours">{isEs ? 'Hora(s)' : 'Hour(s)'}</option>
                          <option value="days">{isEs ? 'Día(s)' : 'Day(s)'}</option>
                          <option value="weeks">{isEs ? 'Semana(s)' : 'Week(s)'}</option>
                          <option value="months">{isEs ? 'Mes(es)' : 'Month(s)'}</option>
                          <option value="years">{isEs ? 'Año(s)' : 'Year(s)'}</option>
                          <option value="permanent">{isEs ? 'Permanente (Indefinida)' : 'Permanent (Indefinite)'}</option>
                        </select>
                      </div>

                      <input
                        type="text"
                        placeholder={isEs ? 'Motivo de la suspensión (ej: Spam, lenguaje inapropiado)...' : 'Reason for suspension...'}
                        value={suspensionReason}
                        onChange={e => setSuspensionReason(e.target.value)}
                        className="input-field"
                        style={{ fontSize: '0.85rem', width: '100%', boxSizing: 'border-box' }}
                      />

                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          disabled={actionLoading || selectedUser.is_admin}
                          onClick={handleSuspendUser}
                          className="btn-secondary"
                          style={{ color: '#ef4444', borderColor: '#ef4444', fontSize: '0.85rem', padding: '0.45rem 1.2rem' }}
                        >
                          {isEs ? 'Suspender Usuario' : 'Suspend User'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action 4.5: Eliminar Toda la Estantería */}
              <div style={{ background: 'rgba(239, 68, 68, 0.04)', padding: '1rem 1.25rem', borderRadius: 12, border: '1px solid rgba(239, 68, 68, 0.25)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#ef4444' }}>
                    <Trash2 size={16} /> {isEs ? 'Eliminar toda la estantería' : 'Delete Entire Shelf'}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {isEs
                      ? 'Elimina por completo todas las obras de su estantería, episodios vistos, números de cómics, progreso, reseñas, valoraciones y favoritos. La música y listas personalizadas se mantienen intactas.'
                      : 'Permanently deletes all shelf works, watched episodes, comic issues, progress, reviews, ratings, and favorites. Music and custom lists remain untouched.'}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleDeleteUserShelf(selectedUser)}
                  className="btn-secondary"
                  style={{
                    color: '#ef4444',
                    borderColor: '#ef4444',
                    fontSize: '0.85rem',
                    padding: '0.45rem 1.2rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <Trash2 size={14} /> {isEs ? 'Eliminar estantería' : 'Delete Shelf'}
                </button>
              </div>

              {/* Action 5: Eliminar Cuenta */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.5rem' }}>


                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {isEs ? 'Acción irreversible' : 'Irreversible action'}
                </div>
                <button
                  type="button"
                  disabled={actionLoading || selectedUser.is_admin}
                  onClick={handleDeleteUser}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#ef4444',
                    cursor: selectedUser.is_admin ? 'not-allowed' : 'pointer',
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    opacity: selectedUser.is_admin ? 0.4 : 1
                  }}
                >
                  <Trash2 size={15} /> {isEs ? 'Eliminar cuenta permanentemente' : 'Permanently delete account'}
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Global Confirm Modal */}
      {confirmDialog && (
        <ConfirmModal
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmText={confirmDialog.confirmText}
          type={confirmDialog.type || 'warning'}
          isLoading={actionLoading}
          onConfirm={confirmDialog.onConfirm}
          onClose={() => closeConfirmDialog(true)}
        />
      )}
    </div>
  );
};

export default AdminPanel;
