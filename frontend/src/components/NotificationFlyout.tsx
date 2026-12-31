import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Calendar, Check, CheckCheck, Trash2, UserPlus, ThumbsUp, MessageSquare, Reply, UserCheck, X, ExternalLink, AtSign, AlertTriangle } from 'lucide-react';
import { apiClient } from '../api/client';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';

export interface NotificationItem {
  id: number;
  recipient_id: number;
  actor_id: number;
  actor_username: string;
  actor_photo_url?: string | null;
  notification_type: 'activity_like' | 'activity_comment' | 'comment_reply' | 'new_follower' | 'follow_request' | 'mention' | string;
  entity_type?: string | null;
  entity_id?: string | null;
  extra_data_json?: string | null;
  is_read?: string | null;
  created_at: string;
}

interface NotificationFlyoutProps {
  isOpen: boolean;
  onClose: () => void;
  onUnreadCountChange?: (count: number) => void;
  ignoreRef?: React.RefObject<HTMLElement | null>;
}

export const NotificationFlyout: React.FC<NotificationFlyoutProps> = ({
  isOpen,
  onClose,
  onUnreadCountChange,
  ignoreRef
}) => {
  const PAGE_SIZE = 30;
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const navigate = useNavigate();
  const location = useLocation();
  const { language } = useTranslation();
  const isEs = language === 'es';

  // Fetch initial page of notifications
  const fetchNotifications = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/notifications/', {
        params: { skip: 0, limit: PAGE_SIZE }
      });
      if (Array.isArray(res.data)) {
        setNotifications(res.data);
        setHasMore(res.data.length === PAGE_SIZE);
      }
    } catch (err) {
      console.error('Error fetching notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    try {
      setLoadingMore(true);
      const res = await apiClient.get('/notifications/', {
        params: { skip: notifications.length, limit: PAGE_SIZE }
      });
      if (Array.isArray(res.data)) {
        setNotifications(prev => {
          const existingIds = new Set(prev.map(n => n.id));
          const uniqueNew = res.data.filter((n: NotificationItem) => !existingIds.has(n.id));
          return [...prev, ...uniqueNew];
        });
        setHasMore(res.data.length === PAGE_SIZE);
      }
    } catch (err) {
      console.error('Error loading more notifications:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      if (onUnreadCountChange) onUnreadCountChange(0);
      apiClient.put('/notifications/mark-seen').catch(() => {});
      fetchNotifications();
    }
  }, [isOpen]);

  // Lock body scroll while notification modal is open on mobile
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  // Click outside to close (desktop flyout)
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ignoreRef?.current && ignoreRef.current.contains(target)) {
        return;
      }
      if (panelRef.current && !panelRef.current.contains(target)) {
        onClose();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen, onClose, ignoreRef]);

  const handleMarkAsRead = async (notifId: number) => {
    try {
      await apiClient.put(`/notifications/${notifId}/read`);
      setNotifications(prev =>
        prev.map(n => (n.id === notifId ? { ...n, is_read: new Date().toISOString() } : n))
      );
    } catch (err) {
      console.error('Error marking as read:', err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await apiClient.put('/notifications/read-all');
      setNotifications(prev =>
        prev.map(n => ({ ...n, is_read: new Date().toISOString() }))
      );
      if (onUnreadCountChange) onUnreadCountChange(0);
    } catch (err) {
      console.error('Error marking all as read:', err);
    }
  };

  const handleDelete = async (e: React.MouseEvent, notifId: number) => {
    e.stopPropagation();
    try {
      await apiClient.delete(`/notifications/${notifId}`);
      setNotifications(prev => prev.filter(n => n.id !== notifId));
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const handleAcceptFollowRequest = async (e: React.MouseEvent, notif: NotificationItem) => {
    e.stopPropagation();
    try {
      setProcessingId(notif.id);
      const reqRes = await apiClient.get('/social/follow-requests');
      const reqItem = reqRes.data?.find((r: any) => r.requester_id === notif.actor_id);
      if (reqItem) {
        await apiClient.post(`/social/follow-requests/${reqItem.id}/accept`);
      }
      await handleMarkAsRead(notif.id);
      setNotifications(prev => prev.filter(n => n.id !== notif.id));
    } catch (err) {
      console.error('Error accepting follow request:', err);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectFollowRequest = async (e: React.MouseEvent, notif: NotificationItem) => {
    e.stopPropagation();
    try {
      setProcessingId(notif.id);
      const reqRes = await apiClient.get('/social/follow-requests');
      const reqItem = reqRes.data?.find((r: any) => r.requester_id === notif.actor_id);
      if (reqItem) {
        await apiClient.post(`/social/follow-requests/${reqItem.id}/reject`);
      }
      await handleDelete(e, notif.id);
    } catch (err) {
      console.error('Error rejecting follow request:', err);
    } finally {
      setProcessingId(null);
    }
  };

  const handleClickItem = (notif: NotificationItem) => {
    if (!notif.is_read) {
      handleMarkAsRead(notif.id);
    }

    // Determine the base background location:
    // If we are already on a modal (e.g. location.state?.backgroundLocation exists), preserve that original background!
    // Otherwise, base it on the current location.
    const baseLocation = (location.state as any)?.backgroundLocation || location;
    const cleanParams = new URLSearchParams(typeof baseLocation === 'object' ? baseLocation.search : '');
    cleanParams.delete('notifications');
    cleanParams.delete('notif_tab');
    const cleanSearch = cleanParams.toString();
    const cleanBgLocation = typeof baseLocation === 'string'
      ? baseLocation.replace(/[?&]notifications(=[^&]*)?/g, '').replace(/[?&]notif_tab(=[^&]*)?/g, '').replace(/[?&]$/, '')
      : {
          ...baseLocation,
          search: cleanSearch ? `?${cleanSearch}` : ''
        };

    onClose();

    if (notif.entity_type === 'system') {
      navigate('/admin');
      return;
    } else if (notif.notification_type === 'admin_warning' || notif.entity_type === 'moderation') {
      let msg = '';
      try {
        const parsed = notif.extra_data_json ? JSON.parse(notif.extra_data_json) : {};
        msg = parsed?.message || '';
      } catch {
        msg = '';
      }
      window.dispatchEvent(
        new CustomEvent('open-admin-warning-modal', {
          detail: { message: msg, date: notif.created_at },
        })
      );
      return;
    } else if (notif.notification_type === 'new_follower' || notif.notification_type === 'follow_request') {
      navigate(`/user/${encodeURIComponent(notif.actor_username)}`);
    } else if (notif.entity_type === 'item') {
      if (notif.entity_id) {
        navigate(`/item/${notif.entity_id}`, {
          state: { backgroundLocation: cleanBgLocation }
        });
      }
    } else if (notif.entity_type === 'activity' || notif.notification_type.startsWith('activity_') || notif.notification_type === 'mention') {
      if (notif.entity_id) {
        navigate(`/post/${notif.entity_id}`, {
          state: { backgroundLocation: cleanBgLocation }
        });
      } else {
        navigate('/social');
      }
    } else if (notif.entity_type === 'guide') {
      navigate(`/guide/${notif.entity_id}`);
    } else {
      navigate(`/user/${encodeURIComponent(notif.actor_username)}`);
    }
  };

  if (!isOpen) return null;

  const renderIcon = (type: string) => {
    switch (type) {
      case 'admin_warning':
        return <AlertTriangle size={16} color="#ef4444" />;
      case 'activity_like':
        return <ThumbsUp size={16} color="#3b82f6" fill="#3b82f6" />;
      case 'activity_comment':
        return <MessageSquare size={16} color="#3b82f6" />;
      case 'comment_reply':
        return <Reply size={16} color="#8b5cf6" />;
      case 'new_follower':
        return <UserCheck size={16} color="#10b981" />;
      case 'follow_request':
        return <UserPlus size={16} color="#f59e0b" />;
      case 'mention':
        return <AtSign size={16} color="#ec4899" />;
      case 'new_release':
        return <Calendar size={11} color="#f59e0b" />;
      default:
        return <Bell size={16} color="var(--accent-primary)" />;
    }
  };

  // Helper to format item titles like in social event cards (e.g. S02E15, specials, comics)
  const formatNotificationItemTitle = (rawTitle?: string | null) => {
    if (!rawTitle) return null;
    const rawText = rawTitle.trim();

    // 1. Episode pattern: "Series - S01E02 - Episode Name" or "S01E02 - Episode Name"
    const epMatch = rawText.match(/^(?:(.*?)\s*-\s*)?[sS](\d+)[eE](\d+)(?:\s*-\s*(.*))?$/);
    if (epMatch) {
      const seriesName = (epMatch[1] || '').trim();
      const seasonNum = parseInt(epMatch[2], 10);
      const episodeNum = parseInt(epMatch[3], 10);
      const sPadded = seasonNum < 10 ? `0${seasonNum}` : `${seasonNum}`;
      const ePadded = episodeNum < 10 ? `0${episodeNum}` : `${episodeNum}`;
      const epCode = isEs ? `T${sPadded} | E${ePadded}` : `S${sPadded} | E${ePadded}`;
      const episodeName = (epMatch[4] || '').trim();

      return (
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>{epCode}</strong>
          {episodeName && (
            <span style={{ color: 'var(--text-secondary)', marginLeft: '0.3rem' }}>
              ({episodeName})
            </span>
          )}
          {seriesName && (
            <span>
              {' '}{isEs ? 'de' : 'of'}{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{seriesName}</strong>
            </span>
          )}
        </span>
      );
    }

    // 2. Special episode pattern: "Series - Especial / Special - Name"
    const specialMatch = rawText.match(/^(.*?)\s*-\s*(?:Especial|Special)\s*-\s*(.*)$/i);
    if (specialMatch) {
      const seriesName = (specialMatch[1] || '').trim();
      const episodeName = (specialMatch[2] || '').trim();
      return (
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>{isEs ? 'Especial' : 'Special'}</strong>
          {episodeName && (
            <span style={{ color: 'var(--text-secondary)', marginLeft: '0.3rem' }}>
              ({episodeName})
            </span>
          )}
          {seriesName && (
            <span>
              {' '}{isEs ? 'de' : 'of'}{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{seriesName}</strong>
            </span>
          )}
        </span>
      );
    }

    // 3. Comic issue pattern: "Series #12 - Title" or "Series #12"
    const comicMatch = rawText.match(/^(.*?)\s*#(\d+(?:\.\d+)?)(?:\s*-\s*(.*))?$/);
    if (comicMatch) {
      const seriesName = (comicMatch[1] || '').trim();
      const issueNum = comicMatch[2].trim();
      const issueTitle = comicMatch[3]?.trim();
      return (
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>#{issueNum}</strong>
          {issueTitle && (
            <span style={{ color: 'var(--text-secondary)', marginLeft: '0.3rem' }}>
              ({issueTitle})
            </span>
          )}
          {seriesName && (
            <span>
              {' '}{isEs ? 'de' : 'of'}{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{seriesName}</strong>
            </span>
          )}
        </span>
      );
    }

    return <strong style={{ color: 'var(--text-primary)' }}>{rawText}</strong>;
  };

  const renderDescription = (notif: NotificationItem) => {
    let extra: any = {};
    try {
      if (notif.extra_data_json) extra = JSON.parse(notif.extra_data_json);
    } catch (e) {}

    const formattedTitle = formatNotificationItemTitle(extra.item_title);

    switch (notif.notification_type) {
      case 'admin_warning':
        if (notif.entity_type === 'system') {
          const detail = extra.reason || extra.message || (notif.entity_id ? `${notif.entity_id}` : '');
          return (
            <span style={{ color: '#f59e0b' }}>
              <strong>{isEs ? 'Alerta de sistema:' : 'System Alert:'}</strong>{' '}
              {detail || (isEs ? 'Se detectó un problema en un servicio externo.' : 'An external service issue was detected.')}
            </span>
          );
        }
        return (
          <span style={{ color: '#ef4444' }}>
            <strong>{isEs ? 'Aviso de moderación:' : 'Moderation Notice:'}</strong>{' '}
            {extra.message ? `"${extra.message}"` : (isEs ? 'Has recibido una advertencia administrativa.' : 'You received an administrative warning.')}
          </span>
        );
      case 'activity_like':
        return (
          <span>
            {formattedTitle ? (
              <>
                {isEs ? 'le dio me gusta a tu actividad de' : 'liked your activity on'}{' '}
                {formattedTitle}
              </>
            ) : (
              <span>{isEs ? 'le dio me gusta a tu actividad' : 'liked your activity'}</span>
            )}
          </span>
        );
      case 'activity_comment':
        return (
          <span>
            {formattedTitle ? (
              <>
                {isEs ? 'comentó en tu actividad de' : 'commented on your activity on'}{' '}
                {formattedTitle}
                {extra.snippet ? `: "${extra.snippet}"` : ''}
              </>
            ) : (
              <>
                {isEs ? 'comentó en tu actividad' : 'commented on your activity'}
                {extra.snippet ? `: "${extra.snippet}"` : ''}
              </>
            )}
          </span>
        );
      case 'comment_reply':
        return (
          <span>
            {isEs ? 'respondió a tu comentario' : 'replied to your comment'}
            {extra.snippet ? `: "${extra.snippet}"` : ''}
          </span>
        );
      case 'mention':
        return (
          <span>
            {isEs ? 'te mencionó en un comentario' : 'mentioned you in a comment'}
            {formattedTitle ? <> ({formattedTitle})</> : ''}
            {extra.snippet ? `: "${extra.snippet}"` : ''}
          </span>
        );
      case 'new_follower':
        return <span>{isEs ? 'comenzó a seguirte' : 'started following you'}</span>;
      case 'new_release': {
        const kind = extra.release_kind;
        const itemTitle = extra.item_title || '';
        const itemType = String(extra.item_type || '').toLowerCase();
        if (kind === 'season') {
          const sNum = extra.season_number ?? 1;
          const epCount = extra.episode_count ?? 0;
          return (
            <span>
              {isEs ? (
                <>Se estrenó la <strong>Temporada {sNum}</strong> de <strong>{itemTitle}</strong> ({epCount} episodios)</>
              ) : (
                <><strong>Season {sNum}</strong> of <strong>{itemTitle}</strong> is out ({epCount} episodes)</>
              )}
            </span>
          );
        }
        if (kind === 'episodes') {
          const sNum = extra.season_number ?? 1;
          const epCount = extra.episode_count ?? 2;
          const firstEp = extra.first_episode;
          const lastEp = extra.last_episode;
          const rangeLabel =
            firstEp != null && lastEp != null
              ? ` (${isEs ? 'T' : 'S'}${sNum} E${firstEp}–E${lastEp})`
              : '';
          return (
            <span>
              {isEs ? (
                <>Salieron <strong>{epCount} nuevos episodios</strong> de <strong>{itemTitle}</strong>{rangeLabel}</>
              ) : (
                <><strong>{epCount} new episodes</strong> of <strong>{itemTitle}</strong> are out{rangeLabel}</>
              )}
            </span>
          );
        }
        if (kind === 'episode') {
          const sNum = extra.season_number ?? 1;
          const eNum = extra.episode_number ?? '';
          const epName = extra.episode_name ? ` (${extra.episode_name})` : '';
          return (
            <span>
              {isEs ? (
                <>Nuevo episodio: <strong>T{sNum} | E{eNum}</strong> de <strong>{itemTitle}</strong>{epName}</>
              ) : (
                <>New episode: <strong>S{sNum} | E{eNum}</strong> of <strong>{itemTitle}</strong>{epName}</>
              )}
            </span>
          );
        }
        if (kind === 'comic_issue') {
          const issueNum = extra.issue_number ?? '';
          const issueName = extra.issue_name ? ` (${extra.issue_name})` : '';
          return (
            <span>
              {isEs ? (
                <>Nuevo número: <strong>#{issueNum}</strong> de <strong>{itemTitle}</strong>{issueName}</>
              ) : (
                <>New issue: <strong>#{issueNum}</strong> of <strong>{itemTitle}</strong>{issueName}</>
              )}
            </span>
          );
        }
        const verbEs =
          itemType === 'movie'
            ? '¡Se estrenó'
            : itemType === 'game'
              ? '¡Se lanzó'
              : itemType === 'book' || itemType === 'manga'
                ? '¡Se publicó'
                : '¡Ya disponible';
        return (
          <span>
            {isEs ? (
              <>{verbEs} <strong>{itemTitle}</strong>!</>
            ) : (
              <><strong>{itemTitle}</strong> is out now!</>
            )}
          </span>
        );
      }
      case 'follow_request':
        return <span>{isEs ? 'solicitó seguirte' : 'requested to follow you'}</span>;
      default:
        return <span>{isEs ? 'interactuó contigo' : 'interacted with you'}</span>;
    }
  };

  const formatTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffMins < 1) return isEs ? 'ahora' : 'just now';
      if (diffMins < 60) return `${diffMins}m`;
      if (diffHours < 24) return `${diffHours}h`;
      if (diffDays < 7) return `${diffDays}d`;
      return d.toLocaleDateString(isEs ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };

  const hasUnread = notifications.some(n => !n.is_read);

  const renderNotificationList = (items: NotificationItem[]) => {
    if (loading) {
      return (
        <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          {isEs ? 'Cargando notificaciones...' : 'Loading notifications...'}
        </div>
      );
    }
    if (items.length === 0) {
      return (
        <div style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          <Bell size={32} style={{ opacity: 0.3, marginBottom: '0.75rem' }} />
          <p style={{ margin: 0, fontSize: '0.92rem' }}>
            {isEs ? 'No tienes notificaciones aún' : 'No notifications yet'}
          </p>
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {items.map(notif => {
          const isUnread = !notif.is_read;
          const isFollowReq = notif.notification_type === 'follow_request';
          const isRelease = notif.notification_type === 'new_release';
          let releaseExtra: any = {};
          if (isRelease && notif.extra_data_json) {
            try { releaseExtra = JSON.parse(notif.extra_data_json); } catch {}
          }

          return (
            <div
              key={notif.id}
              onClick={() => handleClickItem(notif)}
              style={{
                padding: '0.85rem 1.15rem',
                display: 'flex',
                gap: '0.75rem',
                alignItems: 'flex-start',
                borderBottom: '1px solid var(--border-color)',
                background: isUnread ? 'rgba(245, 158, 11, 0.08)' : 'transparent',
                cursor: 'pointer',
                transition: 'background 0.15s ease',
                position: 'relative'
              }}
              onMouseEnter={e => {
                e.currentTarget.style.background = isUnread ? 'rgba(245, 158, 11, 0.14)' : 'rgba(125, 125, 125, 0.08)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = isUnread ? 'rgba(245, 158, 11, 0.08)' : 'transparent';
              }}
            >
              {/* Avatar / Release Poster with type badge */}
              <div style={{ position: 'relative', flexShrink: 0 }}>
                {isRelease ? (
                  releaseExtra.image_url ? (
                    <img
                      src={releaseExtra.image_url}
                      alt={releaseExtra.item_title || ''}
                      style={{ width: '36px', height: '48px', borderRadius: '6px', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '36px',
                        height: '48px',
                        borderRadius: '6px',
                        background: 'rgba(245, 158, 11, 0.16)',
                        color: '#f59e0b',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <Calendar size={16} />
                    </div>
                  )
                ) : notif.actor_photo_url ? (
                  <img
                    src={notif.actor_photo_url}
                    alt={notif.actor_username}
                    style={{ width: '38px', height: '38px', borderRadius: '50%', objectFit: 'cover' }}
                  />
                ) : (
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, var(--accent-primary), #6366f1)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '0.9rem'
                    }}
                  >
                    {(notif.actor_username || 'U')[0].toUpperCase()}
                  </div>
                )}

                <div
                  style={{
                    position: 'absolute',
                    bottom: '-2px',
                    right: '-3px',
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    background: 'var(--bg-secondary, #1e1e24)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.3)'
                  }}
                >
                  {renderIcon(notif.notification_type)}
                </div>
              </div>

              {/* Content */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <p
                  style={{
                    margin: '0 0 0.25rem 0',
                    fontSize: '0.86rem',
                    lineHeight: 1.35,
                    color: 'var(--text-primary)'
                  }}
                >
                  {notif.notification_type !== 'admin_warning' && notif.notification_type !== 'new_release' && (
                    <>
                      <span style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                        {notif.actor_username}
                      </span>{' '}
                    </>
                  )}
                  {renderDescription(notif)}
                </p>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    {formatTime(notif.created_at)}
                  </span>
                  {isUnread && (
                    <span
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        background: 'var(--accent-primary)'
                      }}
                    />
                  )}
                </div>

                {/* Actions for follow request */}
                {isFollowReq && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.5rem',
                      marginTop: '0.6rem'
                    }}
                  >
                    <button
                      onClick={e => handleAcceptFollowRequest(e, notif)}
                      disabled={processingId === notif.id}
                      className="btn-primary"
                      style={{
                        padding: '0.3rem 0.75rem',
                        fontSize: '0.78rem',
                        borderRadius: '16px'
                      }}
                    >
                      {isEs ? 'Aceptar' : 'Accept'}
                    </button>
                    <button
                      onClick={e => handleRejectFollowRequest(e, notif)}
                      disabled={processingId === notif.id}
                      className="btn-secondary"
                      style={{
                        padding: '0.3rem 0.75rem',
                        fontSize: '0.78rem',
                        borderRadius: '16px'
                      }}
                    >
                      {isEs ? 'Rechazar' : 'Reject'}
                    </button>
                  </div>
                )}
              </div>

              {/* Row actions */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', flexShrink: 0 }}>
                {isUnread && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      handleMarkAsRead(notif.id);
                    }}
                    title={isEs ? 'Marcar como leída' : 'Mark as read'}
                    aria-label={isEs ? 'Marcar como leída' : 'Mark as read'}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--accent-primary)',
                      cursor: 'pointer',
                      padding: '0.25rem',
                      borderRadius: '6px',
                      opacity: 0.85,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'opacity 0.15s ease, background 0.15s ease'
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.opacity = '1';
                      e.currentTarget.style.background = 'rgba(245, 158, 11, 0.14)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.opacity = '0.85';
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <Check size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={e => handleDelete(e, notif.id)}
                  title={isEs ? 'Eliminar' : 'Delete'}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '0.25rem',
                    borderRadius: '6px',
                    opacity: 0.6,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                  onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
                  onMouseLeave={e => (e.currentTarget.style.opacity = '0.6')}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          );
        })}
        {hasMore && (
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={loadingMore}
            style={{
              width: '100%',
              padding: '0.75rem',
              border: 'none',
              borderTop: '1px solid var(--border-color)',
              background: 'transparent',
              color: 'var(--accent-primary)',
              fontSize: '0.84rem',
              fontWeight: 600,
              cursor: loadingMore ? 'wait' : 'pointer',
              opacity: loadingMore ? 0.65 : 1,
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={e => {
              if (!loadingMore) e.currentTarget.style.background = 'rgba(245, 158, 11, 0.08)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = 'transparent';
            }}
          >
            {loadingMore
              ? (isEs ? 'Cargando...' : 'Loading...')
              : (isEs ? 'Mostrar más' : 'Show more')}
          </button>
        )}
      </div>
    );
  };

  return createPortal(
    <div
      ref={panelRef}
      className="notification-flyout-panel"
      style={{
        position: 'fixed',
        left: '270px',
        bottom: '20px',
        width: '380px',
        maxHeight: 'min(560px, calc(100vh - 40px))',
        background: 'var(--bg-primary)',
        border: '1px solid var(--border-color)',
        borderRadius: '16px',
        boxShadow: 'var(--card-shadow, 0 25px 50px -12px rgba(0, 0, 0, 0.4))',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        animation: 'slideInLeft 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '1rem 1.25rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--bg-secondary)',
          flexShrink: 0
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <Bell size={18} color="var(--accent-primary)" className="notification-header-bell" />
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
            {isEs ? 'Notificaciones' : 'Notifications'}
          </h3>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <button
            onClick={handleMarkAllAsRead}
            disabled={!hasUnread}
            title={isEs ? 'Marcar todas como leídas' : 'Mark all as read'}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: hasUnread ? 'pointer' : 'default',
              opacity: hasUnread ? 1 : 0.4,
              padding: '0.3rem',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center'
            }}
          >
            <CheckCheck size={17} />
          </button>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '0.3rem',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center'
            }}
          >
            <X size={17} />
          </button>
        </div>
      </div>

      {/* Unified Scrollable List (Always shows all notifications) */}
      <div
        className="notification-list-scroll"
        style={{
          flex: 1,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        {renderNotificationList(notifications)}
      </div>
    </div>,
    document.body
  );
};
