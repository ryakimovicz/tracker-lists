import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { AuthorUsername } from './MentionTag';

interface FollowingUser {
  id: number;
  username: string;
  photo_url?: string | null;
}

const FOLLOWING_TTL_MS = 5 * 60 * 1000;
let followingCache: { userId: number; timestamp: number; users: FollowingUser[] } | null = null;
let followingPromise: Promise<FollowingUser[]> | null = null;

const loadFollowingUsers = async (userId: number): Promise<FollowingUser[]> => {
  if (
    followingCache &&
    followingCache.userId === userId &&
    Date.now() - followingCache.timestamp < FOLLOWING_TTL_MS
  ) {
    return followingCache.users;
  }
  if (followingPromise) return followingPromise;
  followingPromise = apiClient
    .get(`/social/users/${userId}/following`)
    .then((res) => {
      const list: FollowingUser[] = Array.isArray(res.data)
        ? res.data
            .filter((u: any) => u && u.username)
            .map((u: any) => ({
              id: Number(u.id),
              username: String(u.username),
              photo_url: u.photo_url || null,
            }))
        : [];
      followingCache = { userId, timestamp: Date.now(), users: list };
      return list;
    })
    .catch(() => followingCache?.users || [])
    .finally(() => {
      followingPromise = null;
    });
  return followingPromise;
};

interface AutoResizeCommentInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  maxHeight?: number;
  style?: React.CSSProperties;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

export const AutoResizeCommentInput: React.FC<AutoResizeCommentInputProps> = ({
  value,
  onChange,
  placeholder,
  maxLength,
  maxHeight = 120,
  style,
  inputRef,
}) => {
  const { user } = useAuth();
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const resolvedRef = inputRef ?? internalRef;

  const [followingUsers, setFollowingUsers] = useState<FollowingUser[]>(() =>
    followingCache && user?.id && followingCache.userId === user.id ? followingCache.users : []
  );
  const [mentionState, setMentionState] = useState<{
    query: string;
    startIndex: number;
    endIndex: number;
  } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const el = resolvedRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [value, maxHeight, resolvedRef]);

  const updateMentionState = (text: string, caretPos: number | null) => {
    if (!user?.id || caretPos == null) {
      setMentionState(null);
      return;
    }
    const beforeCaret = text.slice(0, caretPos);
    const match = beforeCaret.match(/(?:^|\s)@([a-zA-Z0-9_\-.]*)$/);
    if (!match) {
      setMentionState(null);
      return;
    }
    const query = match[1] || '';
    const startIndex = caretPos - query.length - 1;
    setMentionState({ query, startIndex, endIndex: caretPos });
    setActiveIndex(0);
    loadFollowingUsers(user.id).then((list) => {
      setFollowingUsers(list);
    });
  };

  const filteredUsers = useMemo(() => {
    if (!mentionState) return [];
    const q = mentionState.query.trim().toLowerCase();
    const matches = followingUsers.filter((u) =>
      !q ? true : u.username.toLowerCase().includes(q)
    );
    matches.sort((a, b) => {
      if (!q) return a.username.localeCompare(b.username);
      const aStarts = a.username.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.username.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.username.localeCompare(b.username);
    });
    return matches.reverse();
  }, [mentionState, followingUsers]);

  useEffect(() => {
    if (!mentionState || filteredUsers.length === 0) return;
    setActiveIndex(filteredUsers.length - 1);
    requestAnimationFrame(() => {
      if (dropdownRef.current) {
        dropdownRef.current.scrollTop = dropdownRef.current.scrollHeight;
      }
    });
  }, [mentionState?.query, filteredUsers.length]);

  const selectMention = (username: string) => {
    if (!mentionState) return;
    const prefix = value.slice(0, mentionState.startIndex);
    const suffix = value.slice(mentionState.endIndex);
    const insertion = `@${username} `;
    const nextValue = `${prefix}${insertion}${suffix}`;
    const nextCaret = prefix.length + insertion.length;
    setMentionState(null);
    onChange(nextValue);
    requestAnimationFrame(() => {
      const el = resolvedRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionState && filteredUsers.length > 0 && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % filteredUsers.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + filteredUsers.length) % filteredUsers.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = filteredUsers[activeIndex] || filteredUsers[0];
        if (chosen) selectMention(chosen.username);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionState(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const form = e.currentTarget.form;
      if (form) {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        } else {
          form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        }
      }
    }
  };

  return (
    <div
      style={{
        position: 'relative',
        flex: style?.flex ?? 1,
        minWidth: style?.minWidth ?? 0,
        width: style?.width ?? '100%',
        display: 'flex',
      }}
    >
      {mentionState && filteredUsers.length > 0 && (
        <div
          ref={dropdownRef}
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 6px)',
            left: 0,
            right: 0,
            zIndex: 2200,
            maxHeight: '156px',
            overflowY: 'auto',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: '10px',
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
            padding: '0.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.15rem',
          }}
        >
          {filteredUsers.map((u, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={u.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectMention(u.username);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  width: '100%',
                  padding: '0.42rem 0.6rem',
                  border: 'none',
                  borderRadius: '7px',
                  background: isActive ? 'var(--bg-tertiary)' : 'transparent',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    overflow: 'hidden',
                    background: 'var(--bg-tertiary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: 'var(--accent-primary)',
                    flexShrink: 0,
                  }}
                >
                  {u.photo_url ? (
                    <img
                      src={u.photo_url}
                      alt={u.username}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    u.username.charAt(0).toUpperCase()
                  )}
                </div>
                <AuthorUsername username={u.username} style={{ fontSize: '0.84rem' }} />
              </button>
            );
          })}
        </div>
      )}
      <textarea
        ref={resolvedRef}
        rows={1}
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          updateMentionState(next, e.target.selectionStart);
        }}
        onFocus={(e) => {
          if (typeof window !== 'undefined' && window.innerWidth <= 768) {
            const el = e.currentTarget;
            window.setTimeout(() => {
              try {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              } catch {}
            }, 300);
          }
        }}
        onClick={(e) => {
          updateMentionState(e.currentTarget.value, e.currentTarget.selectionStart);
        }}
        onKeyUp={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
            updateMentionState(e.currentTarget.value, e.currentTarget.selectionStart);
          }
        }}
        onBlur={() => {
          setMentionState(null);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        maxLength={maxLength}
        style={{
          resize: 'none',
          lineHeight: 1.4,
          fontFamily: 'inherit',
          boxSizing: 'border-box',
          overflowY: 'hidden',
          whiteSpace: value ? 'pre-wrap' : 'nowrap',
          overflowX: value ? undefined : 'hidden',
          textOverflow: value ? undefined : 'ellipsis',
          ...style,
          flex: 1,
          width: '100%',
        }}
      />
    </div>
  );
};
