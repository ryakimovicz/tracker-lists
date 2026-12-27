import React, { useEffect, useRef } from 'react';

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
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const resolvedRef = inputRef ?? internalRef;

  useEffect(() => {
    const el = resolvedRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [value, maxHeight, resolvedRef]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
    <textarea
      ref={resolvedRef}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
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
      }}
    />
  );
};
