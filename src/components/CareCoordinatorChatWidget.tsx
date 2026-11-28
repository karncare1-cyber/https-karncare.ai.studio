import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, MessageSquare, Send, ShieldCheck, Wifi, WifiOff, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { CareCoordinatorMessageRecord } from '../types/karncare.ts';
import { maskMobileNumber } from '../utils/phone-mask.ts';

interface CoordinatorMeta {
  coordinatorId: string;
  name: string;
  title: string;
  deskPhoneMasked: string;
  online: boolean;
}

const QUICK_PROMPTS = [
  'Can you confirm my nurse shift handover timing?',
  'How do I verify my nurse attendance OTP & GPS check-in?',
  'Please share medication & vitals instructions with the relief nurse.',
];

export const CareCoordinatorChatWidget: React.FC = () => {
  const { firebaseUser, workspace, apiFetch } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<CareCoordinatorMessageRecord[]>([]);
  const [coordinator, setCoordinator] = useState<CoordinatorMeta>({
    coordinatorId: 'KCO-100001',
    name: 'Meera Krishnan',
    title: 'Senior Care Coordinator · Lavikarnshika Ops Desk',
    deskPhoneMasked: maskMobileNumber('+91-80-4120-9000'),
    online: false,
  });
  const [selectedBookingId, setSelectedBookingId] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const activeBookings = useMemo(() => {
    const all = workspace?.bookings || [];
    return all.filter((b) => !['cancelled'].includes(b.status));
  }, [workspace?.bookings]);

  useEffect(() => {
    if (!selectedBookingId && activeBookings.length > 0) {
      const preferred =
        activeBookings.find((b) => ['active_duty', 'confirmed', 'replacement_pending'].includes(b.status)) ||
        activeBookings[0];
      if (preferred?.id) setSelectedBookingId(preferred.id);
    }
  }, [activeBookings, selectedBookingId]);

  const bookingLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of workspace?.bookings || []) {
      map.set(
        b.id,
        `${b.bookingCode} (${b.is24HourDuty ? '24h Duty' : `${b.shiftDurationHours || 1}h Care`})`
      );
    }
    return map;
  }, [workspace?.bookings]);

  const loadMessages = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{
        coordinator: CoordinatorMeta;
        messages: CareCoordinatorMessageRecord[];
      }>('/api/v1/care-coordinator/messages');
      if (data.coordinator) setCoordinator(data.coordinator);
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sync coordinator chat');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, apiFetch]);

  useEffect(() => {
    if (!firebaseUser) {
      setMessages([]);
      setWsConnected(false);
      return;
    }
    loadMessages();
  }, [firebaseUser, loadMessages]);

  // Real-time WebSocket connection to /ws/care-coordinator
  useEffect(() => {
    if (!firebaseUser) return;
    let unmounted = false;

    const connectSocket = async () => {
      try {
        const token = await firebaseUser.getIdToken();
        if (unmounted || !token) return;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/care-coordinator`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'auth', token }));
        };

        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as {
              type?: string;
              message?: CareCoordinatorMessageRecord;
            };
            if (payload.type === 'chat:ready') {
              setWsConnected(true);
              loadMessages();
            } else if (payload.type === 'chat:message' && payload.message) {
              const incoming = payload.message;
              setMessages((prev) => {
                if (prev.some((m) => m.id === incoming.id)) return prev;
                return [...prev, incoming];
              });
            }
          } catch {
            // Ignore malformed socket frames
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (!unmounted) {
            reconnectTimerRef.current = window.setTimeout(connectSocket, 4000);
          }
        };

        ws.onerror = () => {
          setWsConnected(false);
        };
      } catch {
        setWsConnected(false);
      }
    };

    connectSocket();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [firebaseUser, loadMessages]);

  useEffect(() => {
    if (!isOpen) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const hasUnread = messages.some((m) => !m.isRead && m.senderRole !== 'customer');
    if (hasUnread && firebaseUser) {
      apiFetch('/api/v1/care-coordinator/messages/read', {
        method: 'PATCH',
        body: JSON.stringify({}),
      })
        .then(() => {
          setMessages((prev) => prev.map((m) => ({ ...m, isRead: true })));
        })
        .catch(() => {});
    }
  }, [isOpen, messages, firebaseUser, apiFetch]);

  if (!firebaseUser) {
    return null;
  }

  const unreadCount = messages.filter((m) => !m.isRead && m.senderRole !== 'customer').length;

  const handleSendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? draft).trim();
    if (!content || sending) return;
    setSending(true);
    setError(null);
    if (!textOverride) setDraft('');

    try {
      const res = await apiFetch<{ message: CareCoordinatorMessageRecord }>(
        '/api/v1/care-coordinator/messages',
        {
          method: 'POST',
          body: JSON.stringify({
            messageText: content,
            bookingId: selectedBookingId || null,
          }),
        }
      );
      if (res.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to send message');
      if (!textOverride) setDraft(content);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed bottom-20 right-4 z-40 md:bottom-6 md:right-6">
      {isOpen ? (
        <div
          role="dialog"
          aria-label="Care Coordinator Real-Time Chat"
          className="flex h-[500px] max-h-[75vh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-[390px]"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 bg-[#123B63] px-4 py-3.5 text-white">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#159B91] text-white">
                <Headphones className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold">{coordinator.name}</span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-[#D9B66F] whitespace-nowrap shrink-0">
                    {wsConnected ? (
                      <>
                        <Wifi className="h-2.5 w-2.5 text-emerald-300" />
                        Live
                      </>
                    ) : (
                      <>
                        <WifiOff className="h-2.5 w-2.5 text-amber-300" />
                        Syncing
                      </>
                    )}
                  </span>
                </div>
                <div className="truncate text-[11px] text-slate-200">
                  {coordinator.title} · {coordinator.coordinatorId}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-300 tabular-nums">
                  <ShieldCheck className="h-3 w-3 text-[#D9B66F]" />
                  <span>Desk: {coordinator.deskPhoneMasked}</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close Care Coordinator chat"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Active Care Plan Context Selector */}
          <div className="border-b border-slate-200 bg-[#F7F9FB] px-3.5 py-2">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Active Care Plan Context
            </label>
            <select
              aria-label="Select active care plan for coordinator question"
              value={selectedBookingId}
              onChange={(e) => setSelectedBookingId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#159B91] focus:outline-none"
            >
              <option value="">General Care Coordination</option>
              {activeBookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bookingCode} · {b.is24HourDuty ? '24h Duty' : `${b.shiftDurationHours || 1}h Shift`} ·{' '}
                  {b.locality} ({b.status.replace(/_/g, ' ')})
                </option>
              ))}
            </select>
          </div>

          {/* Conversation Thread */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-white p-3.5 text-xs">
            {loading && messages.length === 0 ? (
              <div className="py-10 text-center text-slate-500">Connecting to Care Coordinator desk...</div>
            ) : messages.length === 0 ? (
              <div className="py-8 text-center text-slate-500">
                Ask your assigned Care Coordinator about shift handovers, nurse arrival OTPs, or patient care updates.
              </div>
            ) : (
              messages.map((m) => {
                const isCustomer = m.senderRole === 'customer';
                const planTag = m.bookingId ? bookingLabelById.get(m.bookingId) : null;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                      <span className="font-semibold text-slate-700">{m.senderName}</span>
                      {planTag && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[#0F766E]">{planTag}</span>
                        </>
                      )}
                    </div>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                        isCustomer
                          ? 'rounded-br-sm bg-[#123B63] text-white'
                          : 'rounded-bl-sm border border-slate-200 bg-[#F7F9FB] text-slate-800'
                      }`}
                    >
                      {m.messageText}
                    </div>
                    <span className="mt-1 font-mono text-[10px] tabular-nums text-slate-400">
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          {/* Quick Question Prompts */}
          <div className="border-t border-slate-100 bg-[#F7F9FB] px-3 py-2">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSendMessage(q)}
                  disabled={sending}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#123B63] hover:border-[#159B91] hover:bg-teal-50/50 transition-colors whitespace-nowrap"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="border-t border-red-200 bg-red-50 px-3 py-1.5 text-[11px] text-red-800">
              {error}
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about your active care plan..."
              maxLength={1500}
              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-[#F7F9FB] px-3 py-2 text-xs text-slate-900 focus:border-[#159B91] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message to Care Coordinator"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#159B91] text-white hover:bg-[#0F766E] disabled:opacity-40 transition-colors"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open Care Coordinator real-time chat"
          className="group flex items-center gap-2.5 rounded-2xl border border-[#D9B66F]/60 bg-[#123B63] px-4 py-3 text-left text-white shadow-xl transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#159B91]"
        >
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#159B91] text-white">
            <MessageSquare className="h-4.5 w-4.5" />
            {wsConnected && (
              <span
                title="Real-time connection active"
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#123B63] bg-emerald-400"
              />
            )}
          </span>
          <span className="pr-1">
            <span className="block text-xs font-semibold leading-tight text-white">
              Care Coordinator
            </span>
            <span className="block text-[11px] text-[#D9B66F]">
              {unreadCount > 0 ? `${unreadCount} unread update` : 'Ask about active care plan'}
            </span>
          </span>
        </button>
      )}
    </div>
  );
};
