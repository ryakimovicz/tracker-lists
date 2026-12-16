import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Send, Reply, Trash2, ThumbsUp, Image as ImageIcon, Flag, ChevronDown, ChevronRight, Languages, EyeOff } from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { shouldShowTranslateButton } from '../utils/languageDetect';
import { KlipyPicker } from './KlipyPicker';
import type { SelectedKlipyMedia } from './KlipyPicker';
import { CommentSortBar } from './CommentSortBar';
import { sortRepliesOldestFirst, sortRootComments, type CommentSortMode } from '../utils/commentSort';
import { MediaAttachmentView } from './ItemDetailsModal';
import { renderFormattedContentWithMentions, AuthorUsername } from './MentionTag';
import { ConfirmModal } from './ConfirmModal';
import { ReportModal } from './ReportModal';
import { AutoResizeCommentInput } from './AutoResizeCommentInput';

export interface ActivityCommentItem {
  id: number;
  activity_id: number;
  user_id: number;
  username: string;
  photo_url?: string | null;
  parent_id?: number | null;
  content?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  audio_url?: string | null;
  is_spoiler?: boolean;
  is_deleted?: boolean;
  votes_count: number;
  is_voted_by_me: boolean;
  created_at: string;
  replies?: ActivityCommentItem[];
}

interface ActivityCommentThreadProps {
  activityId: number;
  onCommentsCountChange?: (count: number) => void;
  composerContainer?: HTMLElement | null;
  headerLeft?: React.ReactNode;
}

export const ActivityCommentThread: React.FC<ActivityCommentThreadProps> = ({
  activityId,
  onCommentsCountChange,
  composerContainer,
  headerLeft
}) => {
  const { user } = useAuth();
  const { language } = useTranslation();
  const isEs = language === 'es';

  const REPLIES_PAGE_SIZE = 5;
  const [comments, setComments] = useState<ActivityCommentItem[]>([]);
  const [commentSortMode, setCommentSortMode] = useState<CommentSortMode>('relevance');
  const [collapsedReplies, setCollapsedReplies] = useState<Record<number, boolean>>({});
  const [visibleRepliesCount, setVisibleRepliesCount] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [selectedMedia, setSelectedMedia] = useState<SelectedKlipyMedia | null>(null);
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [showKlipy, setShowKlipy] = useState(false);

  // Replying
  const [replyTarget, setReplyTarget] = useState<{ id: number; username: string } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyMedia, setReplyMedia] = useState<SelectedKlipyMedia | null>(null);
  const [replyIsSpoiler, setReplyIsSpoiler] = useState(false);
  const [showReplyKlipy, setShowReplyKlipy] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<number, boolean>>({});

  const toggleCollapseReplies = (commentId: number) => {
    setCollapsedReplies(prev => {
      const currentlyCollapsed = prev[commentId] !== false;
      if (!currentlyCollapsed) {
        setVisibleRepliesCount(v => ({ ...v, [commentId]: REPLIES_PAGE_SIZE }));
      }
      return {
        ...prev,
        [commentId]: !currentlyCollapsed
      };
    });
  };

  const countTotal = (items: ActivityCommentItem[]): number => {
    let count = 0;
    for (const item of items) {
      count += 1;
      if (item.replies && item.replies.length > 0) {
        count += countTotal(item.replies);
      }
    }
    return count;
  };

  const fetchComments = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get(`/social/activity/${activityId}/comments`);
      if (Array.isArray(res.data)) {
        setComments(res.data);
        if (onCommentsCountChange) {
          onCommentsCountChange(countTotal(res.data));
        }
      }
    } catch (err) {
      console.error('Error fetching comments:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchComments();
  }, [activityId]);

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !selectedMedia) return;

    try {
      setSubmitting(true);
      await apiClient.post(`/social/activity/${activityId}/comments`, {
        content: text.trim() || null,
        parent_id: null,
        media_url: selectedMedia?.url || null,
        media_type: selectedMedia?.type || null,
        audio_url: (selectedMedia?.type === 'clip' ? selectedMedia.url : null),
        is_spoiler: isSpoiler
      });
      setText('');
      setSelectedMedia(null);
      setIsSpoiler(false);
      await fetchComments();
    } catch (err) {
      console.error('Error posting comment:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostReply = async (e: React.FormEvent, parentId: number) => {
    e.preventDefault();
    if (!replyText.trim() && !replyMedia) return;

    try {
      setSubmitting(true);
      await apiClient.post(`/social/activity/${activityId}/comments`, {
        content: replyText.trim() || null,
        parent_id: parentId,
        media_url: replyMedia?.url || null,
        media_type: replyMedia?.type || null,
        audio_url: (replyMedia?.type === 'clip' ? replyMedia.url : null),
        is_spoiler: replyIsSpoiler
      });
      setReplyText('');
      setReplyMedia(null);
      setReplyIsSpoiler(false);
      setReplyTarget(null);
      // Auto-expand replies on the parent comment so the user immediately sees their new reply
      const findRootCommentId = (items: ActivityCommentItem[], targetId: number): number | null => {
        for (const root of items) {
          if (root.id === targetId) return root.id;
          const desc = getAllDescendantReplies(root);
          if (desc.some(d => d.id === targetId)) return root.id;
        }
        return null;
      };
      const rootId = findRootCommentId(comments, parentId);
      if (rootId) {
        setCollapsedReplies(prev => ({ ...prev, [rootId]: false }));
        setVisibleRepliesCount(prev => ({ ...prev, [rootId]: Math.max(prev[rootId] || REPLIES_PAGE_SIZE, 9999) }));
      }
      await fetchComments();
    } catch (err) {
      console.error('Error replying:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const updateVoteInTree = (nodes: ActivityCommentItem[], commentId: number, voted: boolean, votesCount: number): ActivityCommentItem[] => {
    return nodes.map(n => {
      if (n.id === commentId) {
        return { ...n, is_voted_by_me: voted, votes_count: votesCount };
      }
      if (n.replies && n.replies.length > 0) {
        return {
          ...n,
          replies: updateVoteInTree(n.replies, commentId, voted, votesCount)
        };
      }
      return n;
    });
  };

  const handleVoteComment = async (commentId: number) => {
    try {
      const res = await apiClient.post(`/social/comments/${commentId}/vote`);
      setComments(prev => updateVoteInTree(prev, commentId, res.data.voted, res.data.votes_count));
    } catch (err) {
      console.error('Error voting comment:', err);
    }
  };

  // Confirmation Modal state synced with URL ?delete_comment=<id>
  const [deleteCommentId, setDeleteCommentId] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = new URLSearchParams(window.location.search);
    const id = p.get('delete_comment');
    return id ? Number(id) : null;
  });

  const openDeleteConfirm = (commentId: number) => {
    if (typeof window === 'undefined') return;
    setDeleteCommentId(commentId);
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.set('delete_comment', String(commentId));
    const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
    window.history.pushState(window.history.state, '', newRelative);
  };

  const closeDeleteConfirm = (useBack: boolean = true) => {
    setDeleteCommentId(null);
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('delete_comment')) {
      if (useBack) {
        window.history.back();
      } else {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete('delete_comment');
        const newRelative = currentUrl.pathname + (currentUrl.search || '') + (currentUrl.hash || '');
        window.history.replaceState(window.history.state, '', newRelative);
      }
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      const id = p.get('delete_comment');
      setDeleteCommentId(id ? Number(id) : null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleDeleteComment = async (commentId: number) => {
    try {
      await apiClient.delete(`/social/comments/${commentId}`);
      await fetchComments();
    } catch (err) {
      console.error('Error deleting comment:', err);
    } finally {
      closeDeleteConfirm(true);
    }
  };

  const [reportCommentId, setReportCommentId] = useState<number | null>(null);
  const [translatedComments, setTranslatedComments] = useState<Record<number, { text: string; show: boolean; loading?: boolean }>>({});

  useEffect(() => {
    setTranslatedComments({});
  }, [language]);

  const handleTranslateComment = async (commentId: number, content: string) => {
    if (!content) return;
    const existing = translatedComments[commentId];
    if (existing && existing.text) {
      setTranslatedComments(prev => ({ ...prev, [commentId]: { ...existing, show: !existing.show } }));
      return;
    }
    setTranslatedComments(prev => ({ ...prev, [commentId]: { text: '', show: false, loading: true } }));
    try {
      const res = await apiClient.post('/translate/', { text: content, target_language: language });
      setTranslatedComments(prev => ({
        ...prev,
        [commentId]: { text: res.data?.translated_text || content, show: true, loading: false }
      }));
    } catch {
      setTranslatedComments(prev => ({ ...prev, [commentId]: { text: '', show: false, loading: false } }));
    }
  };

  const handleReportComment = (commentId: number) => {
    if (!user) return;
    setReportCommentId(commentId);
  };

  const handleSubmitCommentReport = async (reason: string) => {
    if (!reportCommentId) return;
    await apiClient.post(`/social/activity/comments/${reportCommentId}/report`, { reason });
  };

  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (replyTarget && replyInputRef.current) {
      replyInputRef.current.focus();
      const len = replyInputRef.current.value.length;
      replyInputRef.current.setSelectionRange(len, len);
    }
  }, [replyTarget?.id]);

  const getAllDescendantReplies = (comment: ActivityCommentItem): ActivityCommentItem[] => {
    const list: ActivityCommentItem[] = [];
    const traverse = (node: ActivityCommentItem) => {
      if (node.replies && node.replies.length > 0) {
        for (const child of node.replies) {
          list.push(child);
          traverse(child);
        }
      }
    };
    traverse(comment);
    return list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  };

  const renderSingleComment = (
    item: ActivityCommentItem, 
    isChild = false,
    collapseOptions?: {
      hasReplies: boolean;
      isCollapsed: boolean;
      repliesCount: number;
      onToggle: () => void;
    }
  ) => {
    const isReplyingThis = replyTarget?.id === item.id;
    const canDelete = user && (user.id === item.user_id || user.is_admin);

    return (
      <div
        key={item.id}
        style={{
          display: 'flex',
          gap: '0.75rem',
          padding: '0.65rem 0'
        }}
      >
        {/* Avatar */}
        {item.is_deleted ? (
          <div
            style={{
              width: isChild ? '28px' : '34px',
              height: isChild ? '28px' : '34px',
              borderRadius: '50%',
              background: 'var(--bg-tertiary, rgba(255,255,255,0.05))',
              color: 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: isChild ? '0.75rem' : '0.85rem',
              fontWeight: 700,
              flexShrink: 0
            }}
          >
            ?
          </div>
        ) : item.photo_url ? (
          <img
            src={item.photo_url}
            alt={item.username}
            style={{ width: isChild ? '28px' : '34px', height: isChild ? '28px' : '34px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
          />
        ) : (
          <div
            style={{
              width: isChild ? '28px' : '34px',
              height: isChild ? '28px' : '34px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, var(--accent-primary), #6366f1)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: isChild ? '0.75rem' : '0.85rem',
              fontWeight: 700,
              flexShrink: 0
            }}
          >
            {(item.username || 'U')[0].toUpperCase()}
          </div>
        )}

        {/* Content body */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.2rem' }}>
            <AuthorUsername
              username={item.username}
              isDeleted={item.is_deleted}
              deletedLabel={isEs ? 'Usuario' : 'User'}
              style={{ fontSize: '0.88rem' }}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {new Date(item.created_at).toLocaleDateString(isEs ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </span>
            {!item.is_deleted && canDelete && (
              <button
                onClick={() => openDeleteConfirm(item.id)}
                title={isEs ? 'Eliminar' : 'Delete'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '0.15rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  marginLeft: '0.1rem'
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
                onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>

          {item.is_deleted ? (
            <p style={{ margin: '0 0 0.35rem 0', fontSize: '0.86rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
              {isEs ? 'Comentario eliminado.' : 'Comment deleted.'}
            </p>
          ) : (() => {
            const isSpoilerHidden = Boolean(item.is_spoiler && user?.id !== item.user_id && !revealedSpoilers[item.id]);
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', marginBottom: '0.3rem' }}>
                {item.is_spoiler && (
                  <span style={{
                    alignSelf: 'flex-start',
                    fontSize: '0.68rem',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    background: 'rgba(239, 68, 68, 0.15)',
                    color: '#ef4444',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px'
                  }}>
                    <EyeOff size={10} />
                    Spoiler
                  </span>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {item.content && (
                    <p style={{ margin: '0 0 0.1rem 0', fontSize: '0.88rem', lineHeight: 1.5, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                      {isSpoilerHidden ? (
                        <span
                          role="button"
                          tabIndex={0}
                          className="spoiler-text-hidden"
                          onClick={() => setRevealedSpoilers(prev => ({ ...prev, [item.id]: true }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setRevealedSpoilers(prev => ({ ...prev, [item.id]: true }));
                            }
                          }}
                          title={isEs ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                        >
                          {renderFormattedContentWithMentions(
                            translatedComments[item.id]?.show ? translatedComments[item.id].text : item.content
                          )}
                        </span>
                      ) : (
                        renderFormattedContentWithMentions(
                          translatedComments[item.id]?.show ? translatedComments[item.id].text : item.content
                        )
                      )}
                    </p>
                  )}

                  {/* Media / GIF / Clip */}
                  {item.media_url && (
                    <div style={{ margin: '0.25rem 0' }}>
                      {isSpoilerHidden ? (
                        <div
                          role="button"
                          tabIndex={0}
                          className="spoiler-media-hidden"
                          onClick={() => setRevealedSpoilers(prev => ({ ...prev, [item.id]: true }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setRevealedSpoilers(prev => ({ ...prev, [item.id]: true }));
                            }
                          }}
                          title={isEs ? 'Clic para mostrar el spoiler' : 'Click to reveal spoiler'}
                        >
                          <div className="spoiler-media-blur">
                            <MediaAttachmentView
                              mediaUrl={item.media_url}
                              mediaType={item.media_type}
                              maxWidth="320px"
                              maxHeight="220px"
                              allowPausePlay={false}
                            />
                          </div>
                        </div>
                      ) : (
                        <MediaAttachmentView
                          mediaUrl={item.media_url}
                          mediaType={item.media_type}
                          maxWidth="320px"
                          maxHeight="220px"
                          allowPausePlay={true}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.25rem' }}>
            {!item.is_deleted && (() => {
              const isOwnItem = Boolean(user?.id != null && item.user_id === user.id);
              const canVote = Boolean(user && !isOwnItem);
              return (
                <button
                  type="button"
                  disabled={!canVote}
                  onClick={canVote ? () => handleVoteComment(item.id) : undefined}
                  title={isOwnItem ? (isEs ? 'No puedes dar like a tu propio comentario' : 'You cannot like your own comment') : undefined}
                  style={{
                    background: item.is_voted_by_me ? 'rgba(59, 130, 246, 0.15)' : 'transparent',
                    border: item.is_voted_by_me ? '1px solid rgba(59, 130, 246, 0.4)' : '1px solid transparent',
                    color: item.is_voted_by_me ? '#3b82f6' : 'var(--text-muted)',
                    borderRadius: '4px',
                    padding: '0.15rem 0.4rem',
                    fontSize: '0.76rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    cursor: canVote ? 'pointer' : 'default'
                  }}
                >
                  <ThumbsUp size={12} fill={item.is_voted_by_me ? '#3b82f6' : 'none'} />
                  <span>{item.votes_count}</span>
                </button>
              );
            })()}

            {user && (
              <button
                onClick={() => {
                  if (isReplyingThis) {
                    setReplyTarget(null);
                  } else {
                    const uname = item.is_deleted ? (isEs ? 'Usuario' : 'User') : item.username;
                    setReplyTarget({ id: item.id, username: uname });
                    setReplyText(`@${uname} `);
                  }
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: isReplyingThis ? 'var(--accent-primary)' : 'var(--text-muted)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem'
                }}
              >
                <Reply size={12} />
                <span>{isReplyingThis ? (isEs ? 'Cancelar' : 'Cancel') : (isEs ? 'Responder' : 'Reply')}</span>
              </button>
            )}

            {collapseOptions?.hasReplies && (
              <button
                onClick={collapseOptions.onToggle}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '0.76rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.15rem 0.35rem'
                }}
              >
                {collapseOptions.isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <span>
                  {collapseOptions.isCollapsed
                    ? (isEs ? `Mostrar ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'respuesta' : 'respuestas'}` : `Show ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'reply' : 'replies'}`)
                    : (isEs ? `Ocultar ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'respuesta' : 'respuestas'}` : `Hide ${collapseOptions.repliesCount} ${collapseOptions.repliesCount === 1 ? 'reply' : 'replies'}`)
                  }
                </span>
              </button>
            )}

            {!item.is_deleted && item.content && (translatedComments[item.id]?.show || shouldShowTranslateButton(item.content, language)) && (
              <button
                type="button"
                disabled={translatedComments[item.id]?.loading}
                onClick={() => handleTranslateComment(item.id, item.content || '')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: translatedComments[item.id]?.show ? 'var(--accent-primary)' : 'var(--text-muted)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.15rem 0.25rem'
                }}
              >
                <Languages size={12} />
                <span>
                  {translatedComments[item.id]?.loading
                    ? '...'
                    : translatedComments[item.id]?.show
                      ? (isEs ? 'Ver original' : 'Show original')
                      : (isEs ? 'Traducir' : 'Translate')}
                </span>
              </button>
            )}

            {!item.is_deleted && user && user.id !== item.user_id && (
              <button
                onClick={() => handleReportComment(item.id)}
                title={isEs ? 'Reportar' : 'Report'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '0.15rem'
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#f59e0b')}
                onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
              >
                <Flag size={12} />
              </button>
            )}
          </div>

          {/* Reply form under this specific comment/reply */}
          {isReplyingThis && (
            <form onSubmit={(e) => handlePostReply(e, item.id)} style={{ marginTop: '0.65rem' }}>
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-end' }}>
                <AutoResizeCommentInput
                  inputRef={replyInputRef}
                  value={replyText}
                  onChange={setReplyText}
                  maxLength={2000}
                  maxHeight={100}
                  placeholder={`${isEs ? 'Respondiendo a' : 'Replying to'} @${item.username}...`}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '0.45rem 0.75rem',
                    borderRadius: '18px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-primary, rgba(0,0,0,0.2))',
                    color: 'var(--text-primary)',
                    fontSize: '0.84rem',
                    outline: 'none'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setReplyIsSpoiler(prev => !prev)}
                  title={isEs ? (replyIsSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler') : (replyIsSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')}
                  aria-pressed={replyIsSpoiler}
                  style={{
                    background: replyIsSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                    border: replyIsSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
                    color: replyIsSpoiler ? '#ef4444' : 'var(--text-muted)',
                    borderRadius: '999px',
                    cursor: 'pointer',
                    padding: '0.3rem 0.42rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    transition: 'all 0.15s ease'
                  }}
                >
                  <EyeOff size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowReplyKlipy(true)}
                  title="KLIPY (GIFs / Memes / Audio)"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-primary)',
                    cursor: 'pointer',
                    padding: '0.35rem'
                  }}
                >
                  <ImageIcon size={18} />
                </button>
                <button
                  type="submit"
                  disabled={submitting || (!replyText.trim() && !replyMedia)}
                  className="btn-primary"
                  style={{ padding: '0.45rem 0.8rem', borderRadius: '20px', fontSize: '0.8rem' }}
                >
                  <Send size={13} />
                </button>
              </div>

              {replyMedia && (
                <div style={{ marginTop: '0.6rem' }}>
                  <MediaAttachmentView
                    mediaUrl={replyMedia.url}
                    mediaType={replyMedia.type}
                    maxWidth="180px"
                    maxHeight="130px"
                    borderAccent
                    isRemovable
                    onRemove={() => setReplyMedia(null)}
                    removeTitle={isEs ? 'Quitar multimedia' : 'Remove media'}
                    allowPausePlay={true}
                  />
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    );
  };

  const composerBar = (
    <div
      className="activity-comment-composer"
      style={{
        borderTop: '1px solid var(--border-color, rgba(255, 255, 255, 0.1))',
        background: 'var(--bg-primary, #0f1523)',
        padding: '0.85rem 1.25rem',
        boxShadow: '0 -8px 24px rgba(0, 0, 0, 0.18)'
      }}
    >
      {user ? (
        <form onSubmit={handlePostComment} style={{ margin: 0 }}>
          {selectedMedia && (
            <div style={{ marginBottom: '0.65rem' }}>
              <MediaAttachmentView
                mediaUrl={selectedMedia.url}
                mediaType={selectedMedia.type}
                maxWidth="220px"
                maxHeight="140px"
                borderAccent
                isRemovable
                onRemove={() => setSelectedMedia(null)}
                removeTitle={isEs ? 'Quitar multimedia' : 'Remove media'}
                allowPausePlay={true}
              />
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-end' }}>
            <AutoResizeCommentInput
              value={text}
              onChange={setText}
              maxLength={2000}
              maxHeight={120}
              placeholder={isEs ? 'Escribe un comentario...' : 'Write a comment...'}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '0.55rem 0.95rem',
                borderRadius: '20px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary, rgba(255,255,255,0.04))',
                color: 'var(--text-primary)',
                fontSize: '0.88rem',
                outline: 'none'
              }}
            />
            <button
              type="button"
              onClick={() => setIsSpoiler(prev => !prev)}
              title={isEs ? (isSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler') : (isSpoiler ? 'Remove spoiler tag' : 'Mark as spoiler')}
              aria-pressed={isSpoiler}
              style={{
                background: isSpoiler ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                border: isSpoiler ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid transparent',
                color: isSpoiler ? '#ef4444' : 'var(--text-muted)',
                borderRadius: '999px',
                cursor: 'pointer',
                padding: '0.38rem 0.5rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                transition: 'all 0.15s ease'
              }}
            >
              <EyeOff size={18} />
            </button>
            <button
              type="button"
              onClick={() => setShowKlipy(true)}
              title="KLIPY (GIFs / Memes / Audio)"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--accent-primary)',
                cursor: 'pointer',
                padding: '0.4rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <ImageIcon size={20} />
            </button>
            <button
              type="submit"
              disabled={submitting || (!text.trim() && !selectedMedia)}
              className="btn-primary"
              style={{
                padding: '0.55rem 0.95rem',
                borderRadius: '20px',
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Send size={15} />
            </button>
          </div>
        </form>
      ) : (
        <div style={{ padding: '0.25rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          {isEs ? 'Inicia sesión para comentar.' : 'Log in to comment.'}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.8rem' }}>
      {(headerLeft || (!loading && comments.length > 1)) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.6rem',
            marginBottom: '0.65rem'
          }}
        >
          {headerLeft ? <div>{headerLeft}</div> : <div />}
          {!loading && comments.length > 1 && (
            <CommentSortBar
              sortMode={commentSortMode}
              onChange={setCommentSortMode}
              language={language}
              compact
              inline
            />
          )}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div style={{ padding: '1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          {isEs ? 'Cargando comentarios...' : 'Loading comments...'}
        </div>
      ) : comments.length === 0 ? (
        <div style={{ padding: '0.75rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          {isEs ? 'Sé el primero en comentar.' : 'Be the first to comment.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {sortRootComments(comments, commentSortMode, (c) => getAllDescendantReplies(c).length).map(rootComment => {
            const descendantReplies = sortRepliesOldestFirst(getAllDescendantReplies(rootComment));
            const hasReplies = descendantReplies.length > 0;
            const isCollapsed = collapsedReplies[rootComment.id] !== false;
            const replyLimit = visibleRepliesCount[rootComment.id] ?? REPLIES_PAGE_SIZE;
            const visibleReplies = descendantReplies.slice(0, replyLimit);
            const remainingReplies = descendantReplies.length - visibleReplies.length;

            return (
              <div key={rootComment.id} style={{ display: 'flex', flexDirection: 'column' }}>
                {/* Root Comment (sticky while its replies are expanded) */}
                <div
                  className={hasReplies && !isCollapsed ? 'sticky-comment-parent' : undefined}
                  style={hasReplies && !isCollapsed ? {
                    position: 'sticky',
                    top: 0,
                    zIndex: 5,
                    background: 'var(--bg-card-solid, var(--bg-primary))',
                    boxShadow: '0 -24px 0 12px var(--bg-primary), 0 4px 10px rgba(0, 0, 0, 0.22)',
                    borderRadius: '6px'
                  } : undefined}
                >
                  {renderSingleComment(rootComment, false, hasReplies ? {
                    hasReplies,
                    isCollapsed,
                    repliesCount: descendantReplies.length,
                    onToggle: () => toggleCollapseReplies(rootComment.id)
                  } : undefined)}
                </div>

                {/* All descendant replies flattened at a single indentation level */}
                {hasReplies && !isCollapsed && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      marginLeft: '1.5rem',
                      paddingLeft: '0.85rem',
                      borderLeft: '2px solid var(--border-color)',
                      marginTop: '0.1rem',
                      marginBottom: '0.4rem'
                    }}
                  >
                    {visibleReplies.map(reply => renderSingleComment(reply, true))}
                    {remainingReplies > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleRepliesCount(prev => ({
                            ...prev,
                            [rootComment.id]: (prev[rootComment.id] ?? REPLIES_PAGE_SIZE) + REPLIES_PAGE_SIZE
                          }))
                        }
                        style={{
                          alignSelf: 'flex-start',
                          marginTop: '0.35rem',
                          marginBottom: '0.2rem',
                          padding: '0.25rem 0.65rem',
                          borderRadius: '999px',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--accent-primary)',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        {isEs
                          ? `Cargar más respuestas (${remainingReplies})`
                          : `Load more replies (${remainingReplies})`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pinned Comment Composer (portaled into modal footer when provided) */}
      {composerContainer !== undefined
        ? (composerContainer ? createPortal(composerBar, composerContainer) : null)
        : composerBar}

      {/* Klipy pickers */}
      {showKlipy && (
        <KlipyPicker
          isOpen={true}
          onClose={() => setShowKlipy(false)}
          onSelectMedia={(m) => {
            setSelectedMedia(m);
            setShowKlipy(false);
          }}
        />
      )}

      {showReplyKlipy && (
        <KlipyPicker
          isOpen={true}
          onClose={() => setShowReplyKlipy(false)}
          onSelectMedia={(m) => {
            setReplyMedia(m);
            setShowReplyKlipy(false);
          }}
        />
      )}

      {/* Delete Comment Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteCommentId !== null}
        title={isEs ? 'Eliminar comentario' : 'Delete comment'}
        message={
          isEs
            ? '¿Estás seguro de que deseas eliminar este comentario? Esta acción no se puede deshacer.'
            : 'Are you sure you want to delete this comment? This action cannot be undone.'
        }
        type="danger"
        confirmText={isEs ? 'Eliminar' : 'Delete'}
        cancelText={isEs ? 'Cancelar' : 'Cancel'}
        onConfirm={() => {
          if (deleteCommentId) {
            handleDeleteComment(deleteCommentId);
          }
        }}
        onClose={() => closeDeleteConfirm(true)}
      />

      {/* Report Comment Modal */}
      <ReportModal
        isOpen={reportCommentId !== null}
        onClose={() => setReportCommentId(null)}
        onSubmit={handleSubmitCommentReport}
        targetLabel={isEs ? 'comentario' : 'comment'}
      />
    </div>
  );
};
