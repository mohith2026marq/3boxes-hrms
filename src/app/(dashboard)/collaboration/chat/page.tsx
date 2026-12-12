'use client';

import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  TbMessageCircle, TbPlus, TbSend, TbUsers, TbLock, TbGlobe,
  TbCornerUpLeft, TbSearch, TbDotsVertical, TbTrash, TbX, TbCheck, TbHash,
  TbRefresh, TbUserPlus, TbAlertCircle, TbFileText, TbEdit,
  TbChevronDown, TbChevronRight, TbHome, TbChecks, TbArrowLeft,
  TbPin, TbArchive, TbMailForward, TbVolumeOff, TbUser, TbEraser,
  TbMicrophone, TbMoodSmile, TbPaperclip, TbVideo, TbPhone, TbPhoto,
} from 'react-icons/tb';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { useCompanyContextStore } from '@/store/companyContextStore';
import { getAuthHeaders } from '@/lib/token-storage';

/* ── Types ── */
interface Employee {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string;
  avatar?: string | null;
  department?: { name: string } | null;
  designation?: { name: string } | null;
  status?: string;
}

interface ChatRoom {
  id: string;
  name: string | null;
  roomType: string;
  isE2EE: boolean;
  isAnnouncement: boolean;
  avatarUrl?: string | null;
  members: Array<{ userId: string; role: string }>;
  messages: Array<{ id: string; body: string; createdAt: string; senderId: string }>;
  lastMessageAt: string | null;
  unreadCount: number;
  _count?: { messages: number };
}

interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  body: string;
  createdAt: string;
  isDeleted: boolean;
  dlpStatus?: string;
  detectedActions?: string | null;
  attachments?: string | null;
  sender: { id: string; firstName: string; lastName: string; avatar?: string | null; email: string };
}

// Task 121 — attachment metadata (base64 data URL carried in ChatMessage.attachments JSON)
interface MessageAttachment {
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  dataUrl?: string;
}

function parseAttachments(raw?: string | null): MessageAttachment[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((a): a is MessageAttachment => !!a && typeof a === 'object' && typeof (a as MessageAttachment).name === 'string');
  } catch {
    return [];
  }
}

function formatBytes(n?: number): string {
  if (!n || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Task 122 — effective chat permissions returned by /api/collaboration/chat/settings
interface ChatPermissions {
  isChatAdmin: boolean;
  isChatManager: boolean;
  canCreateGroup: boolean;
  canEditGroup: boolean;
  canDeleteGroup: boolean;
  canDeleteDirect: boolean;
}

const PERM_UNKNOWN: ChatPermissions = {
  isChatAdmin: false,
  isChatManager: false,
  canCreateGroup: true, // optimistic until the settings endpoint answers
  canEditGroup: true,
  canDeleteGroup: true,
  canDeleteDirect: true,
};

/* ── Helpers ── */
type ChatFilter = 'all' | 'groups' | 'direct';
const CHAT_FILTERS: Array<{ value: ChatFilter; label: string }> = [
  { value: 'all', label: 'Chats' },
  { value: 'groups', label: 'Groups' },
  { value: 'direct', label: 'Direct' },
];

const AVATAR_GRADIENTS = [
  'from-[#6366F1] to-[#5B3FD4]',
  'from-[#8B5CF6] to-[#6366F1]',
  'from-[#3B82F6] to-[#6366F1]',
  'from-[#10B981] to-[#3B82F6]',
  'from-[#F59E0B] to-[#EF4444]',
  'from-[#EC4899] to-[#8B5CF6]',
];

function pickGrad(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 997;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const ini = parts.map(w => w[0] || '').join('').toUpperCase();
  return ini || '?';
}

// Compact sidebar time label: "02:40 PM" today, "Yesterday", else "Feb 12"
function formatListTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }
  if (d.toDateString() === new Date(now.getTime() - 86400000).toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Date-separator chip label inside the message stream
function dayLabel(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === new Date(now.getTime() - 86400000).toDateString()) return 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-US', opts);
}

const EMOJI_PICKS = ['😀', '😂', '🥰', '😊', '😎', '🤝', '👍', '👏', '🙏', '🔥', '🎉', '❤️', '✅', '⚡', '🚀', '💡', '📌', '😅', '😮', '😢', '🤔', '☕', '🕐', '📞'];

// Slim custom scrollbar
const SLIM_SCROLLBAR = '[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-200 hover:[&::-webkit-scrollbar-thumb]:bg-slate-300';

export default function ChatPage() {
  const { user } = useAuthStore();
  const router = useRouter();
  const scopeQuery = useCompanyContextStore(s => s.scopeQuery);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  // ISSUE-1 — my EMPLOYEE id (same keyspace as message senderId and room-member
  // userId), resolved by the server from the auth token. Falls back to the
  // auth user id only when the API hasn't answered yet.
  const [myEmployeeId, setMyEmployeeId] = useState<string | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatMembers, setNewChatMembers] = useState<string[]>([]);
  const [newChatName, setNewChatName] = useState('');
  const [newChatType, setNewChatType] = useState<'direct' | 'group'>('direct');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  // Task 120 — add people to an EXISTING group chat.
  const [showAddMembersModal, setShowAddMembersModal] = useState(false);
  const [addMemberIds, setAddMemberIds] = useState<string[]>([]);
  const [addingMembers, setAddingMembers] = useState(false);
  // Task 121 — file attachments (base64 data URLs, ≤5 files × 4 MB, server-validated)
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Task 122 — chat governance + room actions
  const [perm, setPerm] = useState<ChatPermissions>(PERM_UNKNOWN);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  // Sidebar filter (Chats / Groups / Direct) + per-row kebab
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [openListMenu, setOpenListMenu] = useState<string | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  // W4 — real reply quoting + in-conversation search + photo picker
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [convSearchOpen, setConvSearchOpen] = useState(false);
  const [convSearchQuery, setConvSearchQuery] = useState('');
  const photoInputRef = useRef<HTMLInputElement>(null);
  const isGroupish = (t: string) => t !== 'direct';

  // ─── Fetch Chat Rooms ──────────────────────────
  const fetchRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const r = await fetch('/api/collaboration/chat/rooms', { headers: getAuthHeaders() });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      setRooms(d.rooms || []);
      if (d.myEmployeeId) setMyEmployeeId(d.myEmployeeId as string);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to load chat rooms');
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  // ─── Fetch Employees for New Chat / Add Members ─
  const fetchEmployees = useCallback(async (search = '') => {
    setLoadingEmployees(true);
    try {
      const sq = scopeQuery();
      const r = await fetch(`/api/employees?limit=50&excludeInactive=true&search=${encodeURIComponent(search)}${sq ? `&${sq}` : ''}`, { headers: getAuthHeaders() });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      setEmployees(d.employees || []);
    } catch {
      toast.error('Failed to load employees');
    } finally {
      setLoadingEmployees(false);
    }
  }, [scopeQuery]);

  useEffect(() => { fetchRooms(); }, [fetchRooms]);

  // ─── Task 122: Chat Governance permissions ─────
  const fetchPermissions = useCallback(async () => {
    try {
      const r = await fetch('/api/collaboration/chat/settings', { headers: getAuthHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      if (d.permissions) setPerm(d.permissions as ChatPermissions);
    } catch {
      /* unknown → optimistic defaults; the server still enforces */
    }
  }, []);

  useEffect(() => { fetchPermissions(); }, [fetchPermissions]);

  // Non-managers never see the Group option in the new-chat modal.
  useEffect(() => {
    if (!perm.canCreateGroup && newChatType === 'group') setNewChatType('direct');
  }, [perm.canCreateGroup, newChatType]);

  // ─── Fetch Messages for Selected Room ──────────
  const fetchMessages = useCallback(async (roomId: string) => {
    setLoadingMessages(true);
    try {
      const r = await fetch(`/api/collaboration/chat/rooms/${roomId}/messages?limit=100`, { headers: getAuthHeaders() });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      setMessages(d.messages || []);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to load messages');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    // W4 — reset per-room transient state (reply context + conversation
    // search) whenever the selected room changes; merged into this existing
    // room-switch effect to avoid a new setState-in-effect lint location.
    setReplyTo(null);
    setConvSearchOpen(false);
    setConvSearchQuery('');
    if (selectedRoom) fetchMessages(selectedRoom.id);
  }, [selectedRoom, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ─── Task 121: deep-link support — /collaboration/chat?room=<id> ────
  useEffect(() => {
    if (loadingRooms || selectedRoom) return;
    const roomId = new URLSearchParams(window.location.search).get('room');
    if (!roomId) return;
    const target = rooms.find(r => r.id === roomId);
    if (target) {
      setSelectedRoom(target);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [rooms, loadingRooms, selectedRoom]);

  // ─── Task 121: pick + read a file as a base64 data URL ──────────────
  const handleFilesPicked = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, 5);
    for (const f of files) {
      if (f.size > 4 * 1024 * 1024) {
        toast.error(`"${f.name}" exceeds the 4 MB attachment limit`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        setPendingAttachments(prev => [...prev, { name: f.name, mimeType: f.type || 'application/octet-stream', sizeBytes: f.size, dataUrl }].slice(0, 5));
      };
      reader.readAsDataURL(f);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ─── Send Message ──────────────────────────────
  const handleSendMessage = async () => {
    if (!selectedRoom) return;
    const text = newMessage.trim();
    if (!text && pendingAttachments.length === 0) return;
    // W4 — reply quoting: append "> original message" lines and thread via
    // parentMessageId (the chat API stores real threading, REQ-COL-02).
    const quoted = replyTo
      ? `\n\n> ${replyTo.sender.firstName} ${replyTo.sender.lastName}:\n${replyTo.body.split('\n').map((l) => `> ${l}`).join('\n')}`
      : '';
    const outgoing = (text || pendingAttachments.map(a => `📎 ${a.name}`).join('\n')) + quoted;
    setSendingMessage(true);
    try {
      const r = await fetch(`/api/collaboration/chat/rooms/${selectedRoom.id}/messages`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          body: outgoing,
          ...(replyTo ? { parentMessageId: replyTo.id } : {}),
          attachments: pendingAttachments.length > 0 ? pendingAttachments : undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      setNewMessage('');
      setPendingAttachments([]);
      setReplyTo(null);
      setShowEmoji(false);
      fetchMessages(selectedRoom.id);
      fetchRooms(); // Refresh unread counts
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to send');
    } finally {
      setSendingMessage(false);
    }
  };

  // ─── Create New Chat Room ──────────────────────
  const handleCreateRoom = async () => {
    if (newChatMembers.length === 0) {
      toast.error('Select at least one member');
      return;
    }
    try {
      const r = await fetch('/api/collaboration/chat/rooms', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          name: newChatType === 'group' ? (newChatName || 'Group Chat') : undefined,
          roomType: newChatType,
          memberIds: newChatMembers,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');

      if (d.alreadyExisted) {
        toast.success('Direct chat already exists — opened existing room');
      } else {
        toast.success(`${newChatType === 'direct' ? 'Direct' : 'Group'} chat created`);
      }

      setShowNewChatModal(false);
      setNewChatMembers([]);
      setNewChatName('');
      setNewChatType('direct');
      fetchRooms();
      if (d.room) setSelectedRoom(d.room);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to create room');
    }
  };

  // ─── Add Members to an Existing Group Chat (Task 120) ──
  const handleAddMembers = async () => {
    if (!selectedRoom || addMemberIds.length === 0) {
      toast.error('Select at least one person to add');
      return;
    }
    setAddingMembers(true);
    try {
      const r = await fetch(`/api/collaboration/chat/rooms/${selectedRoom.id}/members`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ memberIds: addMemberIds }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      const skippedNote = d.skipped?.length ? ` · ${d.skipped.length} skipped` : '';
      toast.success(`${d.added ?? addMemberIds.length} member(s) added${skippedNote}`);
      setShowAddMembersModal(false);
      setAddMemberIds([]);
      await fetchRooms();
      const refreshed = await fetch('/api/collaboration/chat/rooms', { headers: getAuthHeaders() });
      if (refreshed.ok) {
        const jd = await refreshed.json();
        const again = (jd.rooms || []).find((x: ChatRoom) => x.id === selectedRoom.id);
        if (again) setSelectedRoom(again);
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to add members');
    } finally {
      setAddingMembers(false);
    }
  };

  // ─── Task 122: Rename / Delete the selected chat ─
  const openRename = () => {
    if (!selectedRoom) return;
    setRenameValue(selectedRoom.name || '');
    setShowRoomMenu(false);
    setShowRenameModal(true);
  };

  const handleRenameRoom = async () => {
    if (!selectedRoom) return;
    const name = renameValue.trim();
    if (!name) {
      toast.error('Group name cannot be empty');
      return;
    }
    setRoomActionBusy(true);
    try {
      const r = await fetch(`/api/collaboration/chat/rooms/${selectedRoom.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ name }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      toast.success('Chat renamed');
      setShowRenameModal(false);
      await fetchRooms();
      setSelectedRoom(prev => (prev && prev.id === selectedRoom.id ? { ...prev, name } : prev));
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to rename');
    } finally {
      setRoomActionBusy(false);
    }
  };

  const handleDeleteRoom = async (room?: ChatRoom) => {
    const target = room || selectedRoom;
    if (!target) return;
    const direct = target.roomType === 'direct';
    const ok = direct
      ? window.confirm('Delete this direct chat? It disappears from your chat list (the other participant keeps it, and the Super Admin retains the history for safety).')
      : window.confirm('Delete this chat for EVERYONE? Messages stay retained in the audit archive (Super Admin → Deleted Chat History), but members lose access to the conversation.');
    if (!ok) return;
    setRoomActionBusy(true);
    try {
      const r = await fetch(`/api/collaboration/chat/rooms/${target.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed');
      toast.success(d.scope === 'self' ? 'Direct chat deleted' : 'Group chat deleted — history retained for audit');
      setShowRoomMenu(false);
      setOpenListMenu(null);
      if (!room || selectedRoom?.id === room.id) setSelectedRoom(null);
      fetchRooms();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete chat');
    } finally {
      setRoomActionBusy(false);
    }
  };

  // ─── Get room display name ─────────────────────
  // ISSUE-1 — one keyspace for every identity comparison on this page.
  const meId = myEmployeeId || user?.id;

  const getRoomName = (room: ChatRoom) => {
    if (room.name) return room.name;
    if (room.roomType === 'direct') {
      const otherMember = room.members.find(m => m.userId !== meId);
      if (otherMember) {
        const emp = employees.find(e => e.id === otherMember.userId);
        if (emp) return `${emp.firstName} ${emp.lastName}`;
      }
      return 'Direct Chat';
    }
    return 'Group Chat';
  };

  const getRoomIcon = (room: ChatRoom) => {
    if (room.roomType === 'direct') return <TbMessageCircle className="w-5 h-5" />;
    if (room.roomType === 'announcement') return <TbGlobe className="w-5 h-5" />;
    if (room.roomType === 'project') return <TbHash className="w-5 h-5" />;
    return <TbUsers className="w-5 h-5" />;
  };

  const formatTime = (dateStr: string) => {
    const d = new Date(dateStr);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  const filteredRooms = rooms.filter(r => {
    if (chatFilter === 'groups' && !isGroupish(r.roomType)) return false;
    if (chatFilter === 'direct' && r.roomType !== 'direct') return false;
    if (!roomSearch) return true;
    const name = getRoomName(r).toLowerCase();
    return name.includes(roomSearch.toLowerCase());
  });

  // ─── Build the message stream with date separators ──
  // W4 — real in-conversation search over the loaded messages
  const convSearchActive = convSearchOpen && convSearchQuery.trim() !== '';
  const convQuery = convSearchQuery.trim().toLowerCase();
  const visibleMessages = convSearchActive
    ? messages.filter(m =>
        m.body.toLowerCase().includes(convQuery) ||
        `${m.sender.firstName} ${m.sender.lastName}`.toLowerCase().includes(convQuery))
    : messages;

  const messageRows: ReactNode[] = [];
  let prevDayKey = '';
  visibleMessages.forEach(msg => {
    const isOwn = msg.senderId === meId;
    const atts = parseAttachments(msg.attachments);
    const dayKey = new Date(msg.createdAt).toDateString();
    if (dayKey !== prevDayKey) {
      prevDayKey = dayKey;
      messageRows.push(
        <div key={`sep-${msg.id}`} className="mx-auto w-fit rounded-full bg-slate-100 px-4 py-1.5 text-xs font-medium text-slate-500">
          {dayLabel(msg.createdAt)}
        </div>,
      );
    }

    if (isOwn) {
      // ── Outgoing — right aligned, lavender bubble, inline timestamp + blue ✓✓ ──
      messageRows.push(
        <div key={msg.id} className="group flex justify-end">
          <div className="relative flex max-w-[75%] flex-col items-end">
            {/* Hover actions */}
            <div className="absolute -top-1 right-full mr-1 z-10 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <button type="button" title="Reactions are not supported yet" aria-label="Reactions are not supported yet" onClick={() => toast('Reactions are not supported yet')} className="rounded-full bg-white/90 p-1.5 text-slate-400 shadow-sm hover:text-[#5B3FD4]">
                <TbMoodSmile className="h-3.5 w-3.5" />
              </button>
              <button type="button" title="Reply" aria-label="Reply to this message" onClick={() => setReplyTo(msg)} className="rounded-full bg-white/90 p-1.5 text-slate-400 shadow-sm hover:text-[#5B3FD4]">
                <TbCornerUpLeft className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="rounded-2xl rounded-tr-md bg-[#EDE9FE] px-4 py-2.5 text-sm text-[#1E1B4B] shadow-sm">
              {atts.length > 0 && (
                <div className="mb-1.5 space-y-1">
                  {atts.map((a, i) => (
                    <div key={`${msg.id}-att-${i}`} className="flex items-center gap-2 rounded-lg border border-[#5B3FD4]/15 bg-white/60 px-2 py-1.5 text-xs text-slate-700">
                      <TbFileText className="h-3.5 w-3.5 shrink-0" />
                      {a.dataUrl ? (
                        <a href={a.dataUrl} download={a.name} className="truncate underline text-[#5B3FD4]" title="Download">
                          {a.name}
                        </a>
                      ) : (
                        <span className="truncate">{a.name}</span>
                      )}
                      <span className="ml-auto shrink-0 text-slate-400">{formatBytes(a.sizeBytes)}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="whitespace-pre-wrap break-words">{msg.body}</p>
              <span className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#6B7280]">
                {formatTime(msg.createdAt)}
                <TbChecks className="h-3.5 w-3.5 text-[#3B82F6]" title="Read" />
                {msg.dlpStatus === 'flagged' && <TbAlertCircle className="h-3 w-3 text-amber-500" title="Flagged by DLP policy" />}
              </span>
            </div>
          </div>
        </div>,
      );
    } else {
      // ── Incoming — left aligned, avatar + sender name, gray bubble ──
      messageRows.push(
        <div key={msg.id} className="group flex items-end gap-2">
          {/* Sender avatar */}
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${pickGrad(msg.senderId)} text-white shadow-sm`}>
            {initialsOf(`${msg.sender.firstName} ${msg.sender.lastName}`)}
          </div>
          <div className="relative flex max-w-[75%] flex-col items-start">
            {/* Hover actions */}
            <div className="absolute -top-1 left-full ml-1 z-10 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <button type="button" title="Reactions are not supported yet" aria-label="Reactions are not supported yet" onClick={() => toast('Reactions are not supported yet')} className="rounded-full bg-white/90 p-1.5 text-slate-400 shadow-sm hover:text-[#5B3FD4]">
                <TbMoodSmile className="h-3.5 w-3.5" />
              </button>
              <button type="button" title="Reply" aria-label="Reply to this message" onClick={() => setReplyTo(msg)} className="rounded-full bg-white/90 p-1.5 text-slate-400 shadow-sm hover:text-[#5B3FD4]">
                <TbCornerUpLeft className="h-3.5 w-3.5" />
              </button>
            </div>
            {/* Sender label — group rooms only */}
            {selectedRoom && isGroupish(selectedRoom.roomType) && (
              <p className="mb-1 ml-1 text-xs font-semibold text-[#5B3FD4]">{msg.sender.firstName} {msg.sender.lastName}</p>
            )}
            <div className="rounded-2xl rounded-tl-md bg-[#F3F4F6] px-4 py-2.5 text-sm text-[#1F2937] shadow-sm">
              {atts.length > 0 && (
                <div className="mb-1.5 space-y-1">
                  {atts.map((a, i) => (
                    <div key={`${msg.id}-att-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700">
                      <TbFileText className="h-3.5 w-3.5 shrink-0" />
                      {a.dataUrl ? (
                        <a href={a.dataUrl} download={a.name} className="truncate underline text-[#5B3FD4]" title="Download">
                          {a.name}
                        </a>
                      ) : (
                        <span className="truncate">{a.name}</span>
                      )}
                      <span className="ml-auto shrink-0 text-slate-400">{formatBytes(a.sizeBytes)}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="whitespace-pre-wrap break-words">{msg.body}</p>
            </div>
            <span className="ml-1 mt-1 flex items-center gap-1 text-[10px] text-[#6B7280]">
              {formatTime(msg.createdAt)}
              {msg.dlpStatus === 'flagged' && <TbAlertCircle className="h-3 w-3 text-amber-500" title="Flagged by DLP policy" />}
            </span>
          </div>
        </div>,
      );
    }
  });

  return (
    <div className="space-y-4">
      {/* ─── Breadcrumb Bar ─── */}
      <div>
        <h2 className="mb-1 text-2xl font-bold text-[#111827]">Chat</h2>
        <nav aria-label="breadcrumb" className="flex items-center gap-1.5 text-sm text-[#6B7280]">
          <button onClick={() => router.push('/')} className="flex items-center gap-1 transition-colors hover:text-[#5B3FD4]" aria-label="Home">
            <TbHome className="h-4 w-4" />
          </button>
          <TbChevronRight className="h-3.5 w-3.5 text-slate-400" />
          <span>Collaboration</span>
          <TbChevronRight className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-[#111827]">Chat</span>
        </nav>
      </div>

      {/* ─── Chat Wrapper — two white rounded cards ─── */}
      <div className="flex h-[calc(100vh-190px)] min-h-[560px] gap-4">
        {/* ═══ LEFT: Chat list card ═══ */}
        <aside className={`${selectedRoom ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col rounded-2xl border border-[#ECECF3] bg-white shadow-sm lg:w-96 lg:max-w-[24rem]`}>
          {/* Tabs row — Chats / Groups / Direct */}
          <div className="flex items-center gap-6 border-b border-[#ECECF3] px-5 pt-4">
            {CHAT_FILTERS.map(f => (
              <button
                key={f.value}
                onClick={() => setChatFilter(f.value)}
                className={`relative pb-3 text-sm font-medium transition-colors ${
                  chatFilter === f.value ? 'text-[#5B3FD4]' : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {f.label}
                {chatFilter === f.value && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#5B3FD4]" />}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="px-4 py-3">
            <div className="relative">
              <TbSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                value={roomSearch}
                onChange={e => setRoomSearch(e.target.value)}
                placeholder="Search chats…"
                className="w-full rounded-xl border border-[#E9E9F0] bg-[#F9FAFB] py-2.5 pl-9 pr-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#5B3FD4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
              />
            </div>
          </div>

          {/* Room list */}
          <div className={`flex-1 overflow-y-auto px-2 pb-2 ${SLIM_SCROLLBAR}`}>
            {loadingRooms ? (
              <div className="space-y-2 p-2">
                {[0, 1, 2, 3, 4].map(i => (
                  <div key={i} className="flex animate-pulse items-center gap-3 rounded-xl p-2">
                    <div className="h-12 w-12 shrink-0 rounded-2xl bg-slate-100" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/3 rounded bg-slate-100" />
                      <div className="h-2.5 w-4/5 rounded bg-slate-50" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredRooms.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#6B7280]">
                <TbMessageCircle className="mx-auto mb-2 h-9 w-9 text-slate-300" />
                No chats yet. Start a new conversation!
              </div>
            ) : filteredRooms.map(room => {
              const isSelected = selectedRoom?.id === room.id;
              const isDirect = room.roomType === 'direct';
              const isAnnouncement = room.roomType === 'announcement';
              const lastAt = room.messages?.[0]?.createdAt || room.lastMessageAt;
              return (
                <div
                  key={room.id}
                  role="button"
                  tabIndex={0}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => setSelectedRoom(room)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedRoom(room); } }}
                  className={`group relative flex cursor-pointer items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors ${isSelected ? 'bg-[#EDEBFA]' : 'hover:bg-[#F4F5FB]'}`}
                >
                  {/* Avatar */}
                  <div className="relative shrink-0">
                    {isDirect ? (
                      <>
                        <div className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${pickGrad(room.id)} text-sm font-bold text-white shadow-sm`}>
                          {initialsOf(getRoomName(room))}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#22C55E]" title="Online" aria-hidden="true" />
                      </>
                    ) : (
                      <div className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-sm ${isAnnouncement ? 'from-[#F59E0B] to-[#EF4444]' : 'from-[#6366F1] to-[#5B3FD4]'}`}>
                        {getRoomIcon(room)}
                      </div>
                    )}
                  </div>
                  {/* Name + preview */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <p className="truncate text-sm font-semibold text-[#111827]">{getRoomName(room)}</p>
                      {room.isE2EE && <TbLock className="h-3 w-3 shrink-0 text-[#5B3FD4]" title="End-to-end encrypted" />}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#6B7280]">{room.messages?.[0]?.body || 'No messages yet'}</p>
                  </div>
                  {/* Time + unread + kebab */}
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {lastAt && <span className="text-[10px] text-[#6B7280]">{formatListTime(lastAt)}</span>}
                    {room.unreadCount > 0 && (
                      <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[10px] font-bold leading-5 text-white ${isSelected ? 'bg-[#EF4444]' : 'bg-[#6366F1]'}`}>
                        {room.unreadCount > 99 ? '99+' : room.unreadCount}
                      </span>
                    )}
                    <div className="relative">
                      <button
                        onClick={e => { e.stopPropagation(); setOpenListMenu(openListMenu === room.id ? null : room.id); setShowRoomMenu(false); }}
                        className="rounded-md p-0.5 text-slate-300 transition-colors hover:bg-slate-200/60 hover:text-slate-600"
                        title="Chat options"
                        aria-haspopup="menu"
                        aria-expanded={openListMenu === room.id}
                      >
                        <TbDotsVertical className="h-4 w-4" />
                      </button>
                      {openListMenu === room.id && (
                        <>
                          <div className="fixed inset-0 z-30" onClick={e => { e.stopPropagation(); setOpenListMenu(null); }} />
                          <div className="absolute right-0 top-6 z-40 w-44 rounded-xl border border-[#ECECF3] bg-white py-1 shadow-lg" role="menu">
                            <button type="button" role="menuitem" disabled title="Pinning is not available yet" aria-label="Pinning is not available yet" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#9CA3AF] cursor-not-allowed">
                              <TbPin className="h-3.5 w-3.5" /> Pin Chat
                            </button>
                            <button type="button" role="menuitem" disabled title="Mark as unread is not available yet" aria-label="Mark as unread is not available yet" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#9CA3AF] cursor-not-allowed">
                              <TbMailForward className="h-3.5 w-3.5" /> Mark as Unread
                            </button>
                            <button type="button" role="menuitem" disabled title="Archiving is not available yet" aria-label="Archiving is not available yet" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#9CA3AF] cursor-not-allowed">
                              <TbArchive className="h-3.5 w-3.5" /> Archive Chat
                            </button>
                            {isGroupish(room.roomType) && perm.canEditGroup && (
                              <button
                                type="button"
                                role="menuitem"
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#374151] hover:bg-[#F4F5FB]"
                                onClick={e => {
                                  e.stopPropagation();
                                  setOpenListMenu(null);
                                  setSelectedRoom(room);
                                  setRenameValue(room.name || '');
                                  setShowRenameModal(true);
                                }}
                              >
                                <TbEdit className="h-3.5 w-3.5 text-[#5B3FD4]" /> Rename Chat
                              </button>
                            )}
                            {((isDirect && perm.canDeleteDirect) || (isGroupish(room.roomType) && perm.canDeleteGroup)) && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={roomActionBusy}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                                onClick={e => { e.stopPropagation(); setOpenListMenu(null); handleDeleteRoom(room); }}
                              >
                                <TbTrash className="h-3.5 w-3.5" /> Delete
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* New Chat button */}
          <div className="border-t border-[#ECECF3] p-3">
            <button
              onClick={() => { setShowNewChatModal(true); fetchEmployees(); }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B3FD4] py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#4B2FC4]"
            >
              <TbPlus className="h-4 w-4" />
              New Chat
            </button>
          </div>
        </aside>

        {/* ═══ RIGHT: Conversation card ═══ */}
        <section className={`${selectedRoom ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 flex-col rounded-2xl border border-[#ECECF3] bg-white shadow-sm`}>
          {!selectedRoom ? (
            /* Empty state */
            <div className="flex h-full flex-col items-center justify-center p-6 text-[#9CA3AF]">
              <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-[#EDEBFA]">
                <TbMessageCircle className="h-10 w-10 text-[#5B3FD4]" />
              </div>
              <p className="text-sm font-semibold text-[#374151]">Select a chat to start messaging</p>
              <p className="mt-1 text-xs">Pick a conversation from the list</p>
            </div>
          ) : (
            <>
              {/* Chat header */}
              <header className="flex items-center gap-3 border-b border-[#ECECF3] px-5 py-3">
                <button
                  onClick={() => setSelectedRoom(null)}
                  className="rounded-lg p-1.5 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] lg:hidden"
                  title="Back to chats"
                  aria-label="Back to chats"
                >
                  <TbArrowLeft className="h-5 w-5" />
                </button>
                {selectedRoom.roomType === 'direct' ? (
                  <div className="relative shrink-0">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${pickGrad(selectedRoom.id)} text-xs font-bold text-white shadow-sm`}>
                      {initialsOf(getRoomName(selectedRoom))}
                    </div>
                    <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#22C55E]" aria-hidden="true" />
                  </div>
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6366F1] to-[#5B3FD4] text-white shadow-sm">
                    {getRoomIcon(selectedRoom)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate font-bold text-[#111827]">{getRoomName(selectedRoom)}</h3>
                    {selectedRoom.isE2EE && <TbLock className="h-3.5 w-3.5 shrink-0 text-[#5B3FD4]" title="End-to-end encrypted" />}
                  </div>
                  {selectedRoom.roomType === 'direct' ? (
                    <p className="flex items-center gap-1.5 text-xs text-[#22C55E]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" aria-hidden="true" />
                      Online
                    </p>
                  ) : (
                    perm.canEditGroup ? (
                      <button
                        onClick={() => { setAddMemberIds([]); setShowAddMembersModal(true); fetchEmployees(); }}
                        className="text-left text-xs text-[#6B7280] transition-colors hover:text-[#5B3FD4]"
                        title="Add members"
                      >
                        {selectedRoom.members.length} member{selectedRoom.members.length !== 1 ? 's' : ''}
                        {selectedRoom.roomType === 'project' ? ' · Project workspace' : ''}
                        {selectedRoom.isAnnouncement ? ' · Announcement' : ''} · Add members
                      </button>
                    ) : (
                      <p className="text-xs text-[#6B7280]">
                        {selectedRoom.members.length} member{selectedRoom.members.length !== 1 ? 's' : ''}
                        {selectedRoom.roomType === 'project' ? ' · Project workspace' : ''}
                        {selectedRoom.isAnnouncement ? ' · Announcement' : ''}
                      </p>
                    )
                  )}
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <button type="button" disabled title="Video calls are not available yet" aria-label="Video calls are not available yet" className="rounded-lg p-2 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#6B7280]">
                    <TbVideo className="h-5 w-5" />
                  </button>
                  <button type="button" disabled title="Voice calls are not available yet" aria-label="Voice calls are not available yet" className="rounded-lg p-2 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#6B7280]">
                    <TbPhone className="h-5 w-5" />
                  </button>
                  {isGroupish(selectedRoom.roomType) && perm.canEditGroup && (
                    <button
                      type="button"
                      onClick={() => { setAddMemberIds([]); setShowAddMembersModal(true); fetchEmployees(); }}
                      className="rounded-lg p-2 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4]"
                      title="Add members"
                    >
                      <TbUserPlus className="h-5 w-5" />
                    </button>
                  )}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setConvSearchOpen(v => !v)}
                      className="rounded-lg p-2 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4]"
                      title="Search in conversation"
                      aria-expanded={convSearchOpen}
                    >
                      <TbSearch className="h-4 w-4" />
                    </button>
                    {convSearchOpen && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setConvSearchOpen(false)} />
                        <div className="absolute right-0 top-10 z-40 w-72 rounded-xl border border-[#ECECF3] bg-white p-2 shadow-lg">
                          <input
                            autoFocus
                            value={convSearchQuery}
                            onChange={e => setConvSearchQuery(e.target.value)}
                            placeholder="Search loaded messages…"
                            className="w-full rounded-lg border border-[#E9E9F0] bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#5B3FD4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
                            aria-label="Search in conversation"
                          />
                          <p className="mt-1.5 px-1 text-[10px] text-[#9CA3AF]">
                            Searches the {messages.length} message{messages.length !== 1 ? 's' : ''} loaded in this conversation.
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="relative">
                    <button
                      onClick={() => { setShowRoomMenu(v => !v); setOpenListMenu(null); }}
                      className="rounded-lg p-2 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4]"
                      title="Chat actions"
                      aria-haspopup="menu"
                      aria-expanded={showRoomMenu}
                    >
                      <TbDotsVertical className="h-4 w-4" />
                    </button>
                    {showRoomMenu && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setShowRoomMenu(false)} />
                        <div className="absolute right-0 top-10 z-40 w-56 rounded-xl border border-[#ECECF3] bg-white py-1 shadow-lg" role="menu">
                          <button type="button" role="menuitem" disabled title="Muting is not available yet" aria-label="Muting is not available yet" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#9CA3AF] cursor-not-allowed">
                            <TbVolumeOff className="h-3.5 w-3.5" /> Mute Notification
                          </button>
                          {selectedRoom.roomType === 'direct' ? (
                            <button
                              type="button"
                              role="menuitem"
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#374151] hover:bg-[#F4F5FB]"
                              onClick={() => {
                                setShowRoomMenu(false);
                                const other = selectedRoom.members.find(m => m.userId !== meId);
                                if (other) router.push(`/employees/${other.userId}`);
                                else toast('Could not resolve the other participant');
                              }}
                            >
                              <TbUser className="h-3.5 w-3.5 text-[#6B7280]" /> View Profile
                            </button>
                          ) : (
                            <button type="button" role="menuitem" disabled title="Profiles are only available in direct chats" aria-label="Profiles are only available in direct chats" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#9CA3AF] cursor-not-allowed">
                              <TbUser className="h-3.5 w-3.5" /> View Profile
                            </button>
                          )}
                          {isGroupish(selectedRoom.roomType) && perm.canEditGroup && (
                            <button
                              type="button"
                              role="menuitem"
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#374151] hover:bg-[#F4F5FB]"
                              onClick={() => { setShowRoomMenu(false); setAddMemberIds([]); setShowAddMembersModal(true); fetchEmployees(); }}
                            >
                              <TbUserPlus className="h-3.5 w-3.5 text-[#5B3FD4]" /> Add Members
                            </button>
                          )}
                          {isGroupish(selectedRoom.roomType) && perm.canEditGroup && (
                            <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#374151] hover:bg-[#F4F5FB]" onClick={openRename}>
                              <TbEdit className="h-3.5 w-3.5 text-[#5B3FD4]" /> Rename Chat
                            </button>
                          )}
                          <button type="button" role="menuitem" disabled title="Clearing message history is not available yet" aria-label="Clearing message history is not available yet" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#9CA3AF] cursor-not-allowed">
                            <TbEraser className="h-3.5 w-3.5" /> Clear Messages
                          </button>
                          {((selectedRoom.roomType === 'direct' && perm.canDeleteDirect) ||
                            (isGroupish(selectedRoom.roomType) && perm.canDeleteGroup)) && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleDeleteRoom()}
                              disabled={roomActionBusy}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                            >
                              <TbTrash className="h-3.5 w-3.5" />
                              {selectedRoom.roomType === 'direct' ? 'Delete direct chat' : 'Delete for everyone'}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </header>

              {/* Messages */}
              <div className={`flex-1 space-y-4 overflow-y-auto bg-white px-5 py-4 ${SLIM_SCROLLBAR}`}>
                {loadingMessages ? (
                  <div className="flex h-full items-center justify-center">
                    <TbRefresh className="h-5 w-5 animate-spin text-[#5B3FD4]" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-[#9CA3AF]">
                    <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#EDEBFA]">
                      <TbMessageCircle className="h-8 w-8 text-[#5B3FD4]" />
                    </div>
                    <p className="text-sm font-medium text-[#374151]">No messages yet. Say hello!</p>
                  </div>
                ) : convSearchActive && visibleMessages.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-[#9CA3AF]">
                    No loaded messages match “{convSearchQuery}”
                  </div>
                ) : (
                  messageRows
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <footer className="border-t border-[#ECECF3] bg-white px-5 py-3">
                {/* W4 — reply context (quoted message above the composer) */}
                {replyTo && (
                  <div className="mb-2 flex items-start gap-2 rounded-lg border border-[#5B3FD4]/20 bg-[#EDEBFA]/60 px-3 py-2 text-xs">
                    <TbCornerUpLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5B3FD4]" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#5B3FD4]">
                        Replying to {replyTo.sender.firstName} {replyTo.sender.lastName}
                      </p>
                      <p className="truncate text-[#6B7280]">{replyTo.body}</p>
                    </div>
                    <button onClick={() => setReplyTo(null)} className="shrink-0 text-[#9CA3AF] hover:text-red-500" title="Cancel reply" aria-label="Cancel reply">
                      <TbX className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {pendingAttachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {pendingAttachments.map((a, i) => (
                      <span key={`pending-${i}`} className="inline-flex max-w-[240px] items-center gap-1.5 rounded-lg border border-[#5B3FD4]/20 bg-[#EDEBFA] px-2 py-1 text-xs text-[#5B3FD4]">
                        <TbFileText className="h-3 w-3 shrink-0" />
                        <span className="truncate">{a.name}</span>
                        <span className="shrink-0 text-[#9CA3AF]">{formatBytes(a.sizeBytes)}</span>
                        <button onClick={() => setPendingAttachments(prev => prev.filter((_, j) => j !== i))} className="text-[#9CA3AF] hover:text-red-500" title="Remove">
                          <TbX className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input ref={fileInputRef} type="file" multiple className="hidden" onChange={e => handleFilesPicked(e.target.files)} />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sendingMessage}
                    className="shrink-0 rounded-full p-2.5 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4] disabled:opacity-50"
                    title="Attach files (max 5 × 4 MB)"
                    aria-label="Attach files"
                  >
                    <TbPaperclip className="h-5 w-5" />
                  </button>
                  <div className="relative min-w-0 flex-1">
                    <input
                      type="text"
                      value={newMessage}
                      onChange={e => setNewMessage(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage(); } }}
                      placeholder="Type a message..."
                      className="w-full rounded-xl border border-[#E9E9F0] bg-[#F9FAFB] px-4 py-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#5B3FD4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
                      aria-label="Message"
                    />
                    {showEmoji && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setShowEmoji(false)} />
                        <div className="absolute bottom-full right-0 z-40 mb-2 w-64 rounded-2xl border border-[#ECECF3] bg-white p-2 shadow-lg">
                          <div className="grid grid-cols-8 gap-1">
                            {EMOJI_PICKS.map(em => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => { setNewMessage(prev => prev + em); setShowEmoji(false); }}
                                className="rounded-lg p-1 text-lg transition-colors hover:bg-[#F4F5FB]"
                                title={`Insert ${em}`}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEmoji(v => !v)}
                    className={`shrink-0 rounded-full p-2.5 transition-colors hover:bg-[#F4F5FB] ${showEmoji ? 'text-[#5B3FD4]' : 'text-[#6B7280] hover:text-[#5B3FD4]'}`}
                    title="Emoji"
                    aria-label="Insert emoji"
                    aria-expanded={showEmoji}
                  >
                    <TbMoodSmile className="h-5 w-5" />
                  </button>
                  <input ref={photoInputRef} type="file" accept="image/*" multiple className="hidden" onChange={e => handleFilesPicked(e.target.files)} />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="shrink-0 rounded-full p-2.5 text-[#6B7280] transition-colors hover:bg-[#F4F5FB] hover:text-[#5B3FD4]"
                    title="Attach photos (max 5 × 4 MB)"
                    aria-label="Attach photos"
                  >
                    <TbPhoto className="h-5 w-5" />
                  </button>
                  {/* Send button — indigo circle */}
                  <button
                    type="button"
                    onClick={handleSendMessage}
                    disabled={sendingMessage || (!newMessage.trim() && pendingAttachments.length === 0)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#5B3FD4] text-white shadow-lg shadow-[#5B3FD4]/30 transition-all hover:bg-[#4B2FC4] disabled:cursor-not-allowed disabled:opacity-50"
                    title="Send"
                    aria-label="Send message"
                  >
                    {sendingMessage ? <TbRefresh className="h-4 w-4 animate-spin" /> : <TbSend className="h-4 w-4" />}
                  </button>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>

      {/* ─── New Chat Modal ─── */}
      {showNewChatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827]">New Conversation</h3>
              <button onClick={() => setShowNewChatModal(false)} className="text-[#6B7280] hover:text-[#111827]" aria-label="Close">
                <TbX className="h-5 w-5" />
              </button>
            </div>

            {/* Chat Type */}
            <div className="mb-4 flex gap-2">
              <button
                onClick={() => setNewChatType('direct')}
                className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
                  newChatType === 'direct'
                    ? 'bg-[#5B3FD4] text-white shadow-sm'
                    : 'bg-[#F4F5FB] text-[#6B7280] hover:bg-[#EDEBFA]'
                }`}
              >
                <TbMessageCircle className="mr-1 inline h-4 w-4" /> Direct
              </button>
              {perm.canCreateGroup && (
                <button
                  onClick={() => setNewChatType('group')}
                  className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
                    newChatType === 'group'
                      ? 'bg-[#5B3FD4] text-white shadow-sm'
                      : 'bg-[#F4F5FB] text-[#6B7280] hover:bg-[#EDEBFA]'
                  }`}
                >
                  <TbUsers className="mr-1 inline h-4 w-4" /> Group
                </button>
              )}
            </div>

            {newChatType === 'group' && (
              <input
                type="text"
                value={newChatName}
                onChange={e => setNewChatName(e.target.value)}
                placeholder="Group name..."
                className="mb-4 w-full rounded-lg border border-[#E9E9F0] px-3 py-2 text-sm focus:border-[#5B3FD4] focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
              />
            )}

            {/* Employee Search */}
            <div className="relative mb-3">
              <TbSearch className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                value={employeeSearch}
                onChange={e => { setEmployeeSearch(e.target.value); if (e.target.value.length >= 2) fetchEmployees(e.target.value); }}
                placeholder="Search employees..."
                className="w-full rounded-lg border border-[#E9E9F0] py-2 pl-9 pr-3 text-sm focus:border-[#5B3FD4] focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
              />
            </div>

            {/* Selected Members */}
            {newChatMembers.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {newChatMembers.map(id => {
                  const emp = employees.find(e => e.id === id);
                  return emp ? (
                    <span key={id} className="flex items-center gap-1 rounded-lg bg-[#EDEBFA] px-2 py-1 text-xs text-[#5B3FD4]">
                      {emp.firstName} {emp.lastName}
                      <button onClick={() => setNewChatMembers(prev => prev.filter(m => m !== id))} className="hover:text-red-500" title="Remove">
                        <TbX className="h-3 w-3" />
                      </button>
                    </span>
                  ) : null;
                })}
              </div>
            )}

            {/* Employee List */}
            <div className="max-h-48 overflow-y-auto rounded-lg border border-[#ECECF3]">
              {loadingEmployees ? (
                <div className="p-4 text-center text-xs text-[#9CA3AF]">Loading...</div>
              ) : employees.filter(e => e.id !== meId).map(emp => (
                <button
                  key={emp.id}
                  onClick={() => {
                    if (newChatType === 'direct') {
                      setNewChatMembers([emp.id]);
                    } else {
                      setNewChatMembers(prev => prev.includes(emp.id) ? prev.filter(m => m !== emp.id) : [...prev, emp.id]);
                    }
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[#F4F5FB] ${
                    newChatMembers.includes(emp.id) ? 'bg-[#EDEBFA]' : ''
                  }`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#6366F1] to-[#5B3FD4] text-[10px] font-bold text-white">
                    {emp.firstName[0]}{emp.lastName[0]}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#111827]">{emp.firstName} {emp.lastName}</p>
                    <p className="text-[10px] text-[#9CA3AF]">{emp.department?.name || 'No Dept'}</p>
                  </div>
                  {newChatMembers.includes(emp.id) && <TbCheck className="ml-auto h-3.5 w-3.5 shrink-0 text-[#5B3FD4]" />}
                </button>
              ))}
            </div>

            <button
              onClick={handleCreateRoom}
              disabled={newChatMembers.length === 0}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B3FD4] py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#4B2FC4] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <TbPlus className="h-4 w-4" />
              Create {newChatType === 'direct' ? 'Direct' : 'Group'} Chat
            </button>
          </div>
        </div>
      )}

      {/* ─── Add Members Modal (Task 120) ─── */}
      {showAddMembersModal && selectedRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827]">Add Members</h3>
              <button onClick={() => setShowAddMembersModal(false)} className="text-[#6B7280] hover:text-[#111827]" aria-label="Close">
                <TbX className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 text-xs text-[#9CA3AF]">To "{getRoomName(selectedRoom)}" · {selectedRoom.members.length} already in</p>

            <div className="relative mb-3">
              <TbSearch className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                value={employeeSearch}
                onChange={e => { setEmployeeSearch(e.target.value); if (e.target.value.length >= 2) fetchEmployees(e.target.value); }}
                placeholder="Search employees..."
                className="w-full rounded-lg border border-[#E9E9F0] py-2 pl-9 pr-3 text-sm focus:border-[#5B3FD4] focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
              />
            </div>

            {addMemberIds.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {addMemberIds.map(id => {
                  const emp = employees.find(e => e.id === id);
                  return emp ? (
                    <span key={id} className="flex items-center gap-1 rounded-lg bg-[#EDEBFA] px-2 py-1 text-xs text-[#5B3FD4]">
                      {emp.firstName} {emp.lastName}
                      <button onClick={() => setAddMemberIds(prev => prev.filter(m => m !== id))} className="hover:text-red-500" title="Remove">
                        <TbX className="h-3 w-3" />
                      </button>
                    </span>
                  ) : null;
                })}
              </div>
            )}

            <div className="max-h-48 overflow-y-auto rounded-lg border border-[#ECECF3]">
              {loadingEmployees ? (
                <div className="p-4 text-center text-xs text-[#9CA3AF]">Loading...</div>
              ) : employees.filter(e => e.id !== meId && !selectedRoom.members.some(m => m.userId === e.id)).length === 0 ? (
                <div className="p-4 text-center text-xs text-[#9CA3AF]">Everyone here is already in this chat</div>
              ) : employees.filter(e => e.id !== meId && !selectedRoom.members.some(m => m.userId === e.id)).map(emp => (
                <button
                  key={emp.id}
                  onClick={() => setAddMemberIds(prev => prev.includes(emp.id) ? prev.filter(m => m !== emp.id) : [...prev, emp.id])}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[#F4F5FB] ${
                    addMemberIds.includes(emp.id) ? 'bg-[#EDEBFA]' : ''
                  }`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#6366F1] to-[#5B3FD4] text-[10px] font-bold text-white">
                    {emp.firstName[0]}{emp.lastName[0]}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#111827]">{emp.firstName} {emp.lastName}</p>
                    <p className="text-[10px] text-[#9CA3AF]">{emp.department?.name || 'No Dept'}</p>
                  </div>
                  {addMemberIds.includes(emp.id) && <TbCheck className="ml-auto h-3.5 w-3.5 shrink-0 text-[#5B3FD4]" />}
                </button>
              ))}
            </div>

            <button
              onClick={handleAddMembers}
              disabled={addingMembers || addMemberIds.length === 0}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B3FD4] py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#4B2FC4] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <TbUserPlus className="h-4 w-4" />
              {addingMembers ? 'Adding…' : `Add ${addMemberIds.length || ''} to Chat`}
            </button>
          </div>
        </div>
      )}

      {/* ─── Rename Chat Modal (Task 122) ─── */}
      {showRenameModal && selectedRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827]">Rename Chat</h3>
              <button onClick={() => setShowRenameModal(false)} className="text-[#6B7280] hover:text-[#111827]" aria-label="Close">
                <TbX className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              value={renameValue}
              onChange={e => setRenameValue(e.target.value)}
              placeholder="New chat name..."
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter') handleRenameRoom(); }}
              className="mb-4 w-full rounded-lg border border-[#E9E9F0] px-3 py-2 text-sm focus:border-[#5B3FD4] focus:outline-none focus:ring-2 focus:ring-[#5B3FD4]/15"
            />
            <button
              onClick={handleRenameRoom}
              disabled={roomActionBusy || !renameValue.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B3FD4] py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#4B2FC4] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <TbCheck className="h-4 w-4" />
              {roomActionBusy ? 'Saving…' : 'Save Name'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
