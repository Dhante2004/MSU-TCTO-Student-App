import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, RefreshCw, Send, Sparkles, X } from 'lucide-react';

export type DolphinCompanion = 'tee_cee' | 'tee_oh' | 'duo';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

interface DolphinAssistantProps {
  appContext?: string;
  hasBottomNav?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const TEE_CEE_AVATAR = '/src/assets/images/tee_cee_dolphin_1796286684429.jpg';
const TEE_OH_AVATAR = '/src/assets/images/tee_oh_dolphin_1796286685340.jpg';

const STARTER_PROMPTS = [
  'How do I pay my fees?',
  'Where is my QR Pass?',
  'What does Pending Sync mean?',
  'What colleges are in MSU-TCTO?',
];

interface PartnerSegment {
  speaker: 'tee_cee' | 'tee_oh' | 'plain';
  text: string;
}

function parsePartnerDialogue(text: string): PartnerSegment[] {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const segments: PartnerSegment[] = [];
  for (const line of lines) {
    if (/^tee\s*cee\s*:/i.test(line)) {
      segments.push({
        speaker: 'tee_cee',
        text: line.replace(/^tee\s*cee\s*:\s*/i, ''),
      });
    } else if (/^tee\s*oh\s*:/i.test(line)) {
      segments.push({
        speaker: 'tee_oh',
        text: line.replace(/^tee\s*oh\s*:\s*/i, ''),
      });
    } else if (segments.length > 0 && segments[segments.length - 1].speaker !== 'plain') {
      segments[segments.length - 1] = {
        ...segments[segments.length - 1],
        text: `${segments[segments.length - 1].text}\n${line}`,
      };
    } else {
      segments.push({ speaker: 'plain', text: line });
    }
  }

  return segments.length > 0 ? segments : [{ speaker: 'plain', text }];
}

function renderAssistantText(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}

export function DolphinAssistant({
  appContext,
  hasBottomNav = false,
  isOpen: controlledOpen,
  onOpenChange,
}: DolphinAssistantProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome_partner_1',
      role: 'assistant',
      text: 'Tee Cee: Marhaban! I am Tee Cee, your pink dolphin guide for checking fees, clearances, and campus offices.\nTee Oh: And I am Tee Oh, her blue dolphin partner! Ask us together about your QR ID Pass, paying cash at booths, or anything about MSU-TCTO.',
      createdAt: new Date().toISOString(),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen, loading]);

  const requestPartnerReply = async (trimmed: string, historySource: ChatMessage[]) => {
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setLoading(true);

    try {
      const response = await fetch('/api/dolphin-chat', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          companion: 'duo',
          message: trimmed,
          appContext,
          history: historySource.slice(-8).map((m) => ({
            role: m.role === 'user' ? 'user' : 'model',
            text: m.text,
          })),
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const rawBody = await response.text();
      const trimmedBody = rawBody.trimStart();

      if (contentType.includes('text/html') || trimmedBody.startsWith('<')) {
        throw new Error(
          'The chat endpoint returned a web page instead of a chat reply. Reload this page or tap Retry to reconnect to Tee Cee & Tee Oh.'
        );
      }

      let payload: { reply?: string; error?: string } = {};
      if (rawBody) {
        try {
          payload = JSON.parse(rawBody) as { reply?: string; error?: string };
        } catch {
          throw new Error(
            `Unexpected chat response format (HTTP ${response.status}). Please tap Retry.`
          );
        }
      }

      if (!response.ok || !payload.reply) {
        throw new Error(
          payload.error || `Unable to reach Tee Cee & Tee Oh right now (HTTP ${response.status}).`
        );
      }

      const aiMsg: ChatMessage = {
        id: `ai_${Date.now()}`,
        role: 'assistant',
        text: payload.reply,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setLastFailedPrompt(trimmed);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not connect to Tee Cee & Tee Oh right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    const prevHistory = messages;
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    await requestPartnerReply(trimmed, prevHistory);
  };

  const retryLastPrompt = async () => {
    if (!lastFailedPrompt || loading) return;
    await requestPartnerReply(lastFailedPrompt, messages.slice(0, -1));
  };

  return (
    <>
      {/* Floating Partner Launcher Button */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            key="partner-launcher"
            type="button"
            initial={{ opacity: 0, scale: 0.85, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 12 }}
            whileHover={{ y: -2, scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => setOpen(true)}
            aria-label="Ask Tee Cee and Tee Oh MSU-TCTO Campus Partners"
            className={`fixed right-4 md:right-6 z-40 min-h-[48px] pl-2 pr-4 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg hover:shadow-xl flex items-center gap-2.5 ${
              hasBottomNav ? 'bottom-[74px] md:bottom-6' : 'bottom-4 md:bottom-6'
            }`}
          >
            <span className="flex -space-x-2 shrink-0">
              <motion.img
                animate={{ y: [0, -2, 0] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                src={TEE_CEE_AVATAR}
                alt="Tee Cee Pink Dolphin"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover ring-2 ring-[#61063B] bg-pink-50"
              />
              <motion.img
                animate={{ y: [0, -2, 0] }}
                transition={{ duration: 2.6, delay: 0.35, repeat: Infinity, ease: 'easeInOut' }}
                src={TEE_OH_AVATAR}
                alt="Tee Oh Blue Dolphin"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover ring-2 ring-[#03045E] bg-blue-50"
              />
            </span>
            <span className="text-left leading-tight">
              <span className="block text-xs font-bold text-[#03045E] dark:text-white whitespace-nowrap">
                Tee Cee &amp; Tee Oh
              </span>
              <span className="block text-[10px] text-[#61063B] dark:text-pink-300 font-medium whitespace-nowrap">
                Ask Campus Partners
              </span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Partner Chat Sheet / Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="partner-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 sm:inset-auto sm:bottom-6 sm:right-6 z-50 bg-black/40 sm:bg-transparent flex items-end sm:items-stretch justify-center sm:justify-end"
            onClick={() => setOpen(false)}
          >
            <motion.section
              aria-label="Tee Cee and Tee Oh Campus Partners Chat"
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:w-[420px] h-[86vh] sm:h-[600px] max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Mobile Drag Handle */}
              <div className="sm:hidden flex justify-center pt-2 pb-0.5 bg-gradient-to-r from-[#61063B] to-[#03045E]">
                <div className="w-10 h-1 rounded-full bg-white/30" />
              </div>

              {/* Partner Header */}
              <div className="bg-gradient-to-r from-[#61063B] to-[#03045E] text-white px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex -space-x-2.5 shrink-0">
                    <motion.img
                      animate={{ y: [0, -2, 0] }}
                      transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                      src={TEE_CEE_AVATAR}
                      alt="Tee Cee Pink Dolphin"
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover ring-2 ring-pink-200"
                    />
                    <motion.img
                      animate={{ y: [0, -2, 0] }}
                      transition={{ duration: 3, delay: 0.4, repeat: Infinity, ease: 'easeInOut' }}
                      src={TEE_OH_AVATAR}
                      alt="Tee Oh Blue Dolphin"
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover ring-2 ring-blue-200"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate flex items-center gap-1.5">
                      <span>Tee Cee &amp; Tee Oh</span>
                      <Sparkles className="w-3.5 h-3.5 text-pink-200 shrink-0" />
                    </div>
                    <div className="text-[11px] text-white/85 truncate">
                      MSU-TCTO Student Help Partners
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Close partner chat"
                  onClick={() => setOpen(false)}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition-all shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Partner Roles Banner (Unboxed text, clean separation) */}
              <div className="px-4 py-2 bg-[#F5F5F7] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-[11px]">
                <div className="flex items-center gap-1.5 text-[#61063B] dark:text-pink-300 font-medium truncate">
                  <span className="font-bold">Tee Cee:</span>
                  <span className="text-slate-600 dark:text-slate-400 truncate">Fees &amp; Campus</span>
                </div>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                <div className="flex items-center gap-1.5 text-[#03045E] dark:text-blue-300 font-medium truncate">
                  <span className="font-bold">Tee Oh:</span>
                  <span className="text-slate-600 dark:text-slate-400 truncate">QR Pass &amp; Sync</span>
                </div>
              </div>

              {/* Messages Area */}
              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 bg-white dark:bg-slate-900"
              >
                {messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="flex justify-end"
                      >
                        <div className="max-w-[82%] rounded-2xl rounded-br-sm px-3.5 py-2.5 bg-[#03045E] text-white text-xs leading-relaxed whitespace-pre-wrap">
                          {msg.text}
                        </div>
                      </motion.div>
                    );
                  }

                  const segments = parsePartnerDialogue(msg.text);
                  return (
                    <div key={msg.id} className="space-y-2">
                      {segments.map((seg, idx) => {
                        const isTeeCee = seg.speaker === 'tee_cee';
                        const isTeeOh = seg.speaker === 'tee_oh';
                        const avatar = isTeeOh ? TEE_OH_AVATAR : TEE_CEE_AVATAR;
                        const speakerName = isTeeCee
                          ? 'Tee Cee'
                          : isTeeOh
                          ? 'Tee Oh'
                          : 'Tee Cee & Tee Oh';

                        return (
                          <motion.div
                            key={`${msg.id}_${idx}`}
                            initial={{ opacity: 0, y: 8, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{
                              duration: 0.2,
                              delay: idx * 0.08,
                              ease: [0.16, 1, 0.3, 1],
                            }}
                            className="flex items-end gap-2"
                          >
                            <img
                              src={avatar}
                              alt={speakerName}
                              referrerPolicy="no-referrer"
                              className={`w-7 h-7 rounded-full object-cover shrink-0 ring-1 ${
                                isTeeOh ? 'ring-[#03045E]/40' : 'ring-[#61063B]/40'
                              }`}
                            />
                            <div className="max-w-[84%] rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-[#F5F5F7] dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs leading-relaxed whitespace-pre-wrap border border-slate-200/70 dark:border-slate-700">
                              {(isTeeCee || isTeeOh) && (
                                <span
                                  className={`block text-[11px] font-bold mb-0.5 ${
                                    isTeeCee
                                      ? 'text-[#61063B] dark:text-pink-300'
                                      : 'text-[#03045E] dark:text-blue-300'
                                  }`}
                                >
                                  {speakerName}
                                </span>
                              )}
                              {renderAssistantText(seg.text)}
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  );
                })}

                {loading && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
                  >
                    <div className="flex -space-x-1.5">
                      <motion.img
                        animate={{ y: [0, -3, 0] }}
                        transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
                        src={TEE_CEE_AVATAR}
                        alt="Tee Cee thinking"
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full object-cover ring-1 ring-[#61063B]/50"
                      />
                      <motion.img
                        animate={{ y: [0, -3, 0] }}
                        transition={{ duration: 0.9, delay: 0.25, repeat: Infinity, ease: 'easeInOut' }}
                        src={TEE_OH_AVATAR}
                        alt="Tee Oh thinking"
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full object-cover ring-1 ring-[#03045E]/50"
                      />
                    </div>
                    <span>Tee Cee &amp; Tee Oh are typing together</span>
                    <span className="inline-flex items-center gap-0.5">
                      {[0, 1, 2].map((dot) => (
                        <motion.span
                          key={dot}
                          animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                          transition={{ duration: 0.8, delay: dot * 0.15, repeat: Infinity }}
                          className="w-1 h-1 rounded-full bg-[#61063B] dark:bg-pink-300"
                        />
                      ))}
                    </span>
                  </motion.div>
                )}

                {errorMsg && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                    {lastFailedPrompt && (
                      <button
                        type="button"
                        onClick={retryLastPrompt}
                        disabled={loading}
                        className="min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-[11px] font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 hover:bg-red-100/60 dark:hover:bg-red-900/30 active:scale-[0.97] transition-all"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </motion.div>
                )}
              </div>

              {/* Quick Student Questions */}
              <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {STARTER_PROMPTS.map((prompt) => (
                  <motion.button
                    key={prompt}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    disabled={loading}
                    onClick={() => sendMessage(prompt)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-[#61063B] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {prompt}
                  </motion.button>
                ))}
              </div>

              {/* Message Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage(input);
                }}
                className="p-3 pb-safe border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Tee Cee & Tee Oh anything..."
                  maxLength={1000}
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F5F5F7] dark:bg-slate-950 text-base sm:text-sm text-slate-900 dark:text-white"
                />
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.94 }}
                  disabled={loading || !input.trim()}
                  aria-label="Send message to Tee Cee and Tee Oh"
                  className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#61063B] text-white flex items-center justify-center hover:bg-[#4c052e] disabled:opacity-40 transition-colors shrink-0"
                >
                  <Send className="w-4 h-4" />
                </motion.button>
              </form>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
