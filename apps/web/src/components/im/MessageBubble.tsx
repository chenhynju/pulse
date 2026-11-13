'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import type { Message } from '@/store/im';


export default function MessageBubble({ message }: { message: Message }) {
  const me = useAuthStore((s) => s.user);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const attachmentId = message.attachment?.id;
  useEffect(() => {
    if (message.type !== 'IMAGE' || !attachmentId) return;
    let active = true;
    let objectUrl: string | undefined;
    api.get(`/messages/attachments/${attachmentId}/download`, { responseType: 'blob' })
      .then(({ data }) => { if (active) { objectUrl = URL.createObjectURL(data); setImageUrl(objectUrl); } })
      .catch(() => { if (active) setError('图片加载失败'); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachmentId, message.type]);
  const download = async () => {
    try {
      setError('');
      const { data } = await api.get(`/messages/attachments/${attachmentId}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a'); link.href = url; link.download = message.attachment?.name ?? 'attachment'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError('附件下载失败，请重试'); }
  };
  const isMe = message.senderId === me?.id;

  return (
    <div className={`flex gap-2 mb-3 ${isMe ? 'flex-row-reverse' : ''}`}>
      <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-xs font-semibold text-slate-600 shrink-0">
        {(message.senderName || 'U').slice(0, 1)}
      </div>
      <div className={`max-w-[70%] ${isMe ? 'items-end' : 'items-start'} flex flex-col`}>
        {!isMe && (
          <span className="text-xs text-slate-500 mb-1">{message.senderName || '未知用户'}</span>
        )}
        <div
          className={`px-3 py-2 rounded-lg text-sm ${
            isMe ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-800'
          }`}
        >
          {error ? <span role="alert">{error}</span> : null}
          {message.type === 'TEXT' && <div className="whitespace-pre-wrap">{message.content}</div>}
          {message.type === 'IMAGE' && message.attachment && imageUrl && (
            // Authenticated blob URL: Next image optimizer cannot forward tenant credentials.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt={message.attachment.name}
              className="max-w-[240px] max-h-[240px] rounded"
            />
          )}
          {message.type === 'FILE' && message.attachment && (
            <button type="button" onClick={download}
              className="flex items-center gap-2 underline"
            >
              <span>📎</span>
              <span className="truncate max-w-[200px]">{message.attachment.name}</span>
            </button>
          )}
        </div>
        <span className="text-[10px] text-slate-400 mt-0.5">
          {new Date(message.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    </div>
  );
}
