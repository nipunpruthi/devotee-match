// Devotee Match Helper: chat windows for devoteematch.com.
// You can message only people you are connected with. Everyone else appears by their DM ID, read-only.
(() => {
  const CHAT_POLL_MS = 60000, CHAT_IDLE_POLL_MS = 300000, CHAT_FRESH_MS = 10000, CHAT_MAX_WINDOWS = 3;
  const LS_CHATS = "dmh_chats", LS_READ = "dmh_chat_read", LS_NAMES = "dmh_names";
  const NAME_MAX_TTL = 15 * 864e5, NAME_FAIL_TTL = 864e5, SEEN_TTL_MS = 600000;
  const NOT_CONNECTED = "Not connected: you can message this person only after the invitation is accepted.";
  let host = null;
  const ui = {};

  // ---------- helpers ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const csrf = () => (document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1] || "";
  const imageUrl = (p) => (p ? location.origin + "/media" + (p.startsWith("/") ? p : "/" + p) : null);
  const getMemberId = () => {
    const m = location.pathname.match(/\/(?:member|profile)\/(DM[A-Z]\d+)/i);
    return m ? m[1].toUpperCase() : null;
  };
  const myUsername = () => {
    try { return JSON.parse(decodeURIComponent((document.cookie.match(/(?:^|;\s*)myaccount=([^;]+)/) || [])[1])).username; } catch (e) { return null; }
  };
  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    Object.assign(n, props);
    kids.forEach((k) => n.append(k));
    return n;
  }
  async function fetchJson(url, timeoutMs = 20000) {
    const u = new URL(url, location.origin);
    if (u.origin !== location.origin) throw new Error("Refusing cross-site URL");
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : 0;
    let res;
    try {
      res = await fetch(u.pathname + u.search, { signal: ctl ? ctl.signal : undefined, credentials: "same-origin",
        headers: { Accept: "application/json, text/plain, */*", "X-Requested-With": "XMLHttpRequest", "X-CSRFToken": csrf() } });
    } catch (e) { throw new Error(e && e.name === "AbortError" ? "timed out after " + timeoutMs / 1000 + "s" : e.message); }
    finally { clearTimeout(timer); }
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }
  async function postJson(path, body) {
    const res = await fetch(path, { method: "POST", credentials: "same-origin", body: JSON.stringify(body), headers: {
      Accept: "application/json, text/plain, */*", "Content-Type": "application/json;charset=utf-8", "X-Requested-With": "XMLHttpRequest", "X-CSRFToken": csrf() } });
    let data = null; try { data = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) {
      const why = data && (data.detail || data.message || data.error || data.status || (typeof data === "string" ? data : ""));
      throw new Error("HTTP " + res.status + (why ? ": " + (typeof why === "string" ? why : JSON.stringify(why)).slice(0, 200) : ""));
    }
    if (data && data.success === false) throw new Error("the site answered success=false");
    if (data && typeof data.status === "string" && !/^success$/i.test(data.status)) throw new Error("the site answered: " + data.status);
    return data;
  }

  // ---------- who may be messaged ----------
  // <gates>
  // The site's code: accepted 0 = waiting for a reply, 1 = accepted (connected), 2 = declined, 3 = cancelled.
  const isConnected = (c) => !!c && c.accepted === 1;
  const isBroken = (c) => c.accepted === 2 || c.accepted === 3 || /declin|cancel/i.test(c.status_msg_text || "");
  // In the list only if there is at least one message, sent or received.
  const listable = (c) => !!c && !!c.username && !c.hide_conversation && !c._stub && (c.messages || []).length > 0;
  const canSend = (c) => isConnected(c);
  // </gates>

  const chat = { convs: {}, loaded: false, open: [], wins: new Map(), names: {}, nameBusy: false, nameQueue: [], nameCur: null,
    listOpen: false, started: false, inflight: null, fetchedAt: 0, seen: {}, seenWanted: new Set() };
  try { chat.open = JSON.parse(sessionStorage.getItem(LS_CHATS) || "[]").filter((x) => x && x.u).slice(0, CHAT_MAX_WINDOWS); } catch (e) { chat.open = []; }
  const saveChats = () => { try { sessionStorage.setItem(LS_CHATS, JSON.stringify(chat.open)); } catch (e) { /* ignore */ } };

  // The name is shown only for a connected person; everyone else is their DM ID.
  const chatName = (u) => (isConnected(chat.convs[u]) && chat.names[u]) || u;

  // ---------- unread (the site's flag does not always clear, so we also remember what we have read) ----------
  const readSigs = (() => { try { return JSON.parse(localStorage.getItem(LS_READ) || "{}") || {}; } catch (e) { return {}; } })();
  const saveReadSigs = () => { try { localStorage.setItem(LS_READ, JSON.stringify(readSigs)); } catch (e) { /* ignore */ } };
  const hashStr = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
  const convSig = (c) => { const m = (c.messages || [])[0] || {}; return hashStr((c.messages || []).length + "|" + (m.text || "") + "|" + (m.messagetime || "")); };
  const unreadOf = (c) => c && c.read === false && !c.hide_conversation && !isBroken(c) && readSigs[c.username] !== convSig(c);
  const unreadCount = () => Object.values(chat.convs).filter((c) => listable(c) && unreadOf(c)).length;
  function paintBadge() {
    if (!ui.chatBadge) return;
    const n = unreadCount();
    ui.chatBadge.textContent = n > 99 ? "99+" : String(n);
    ui.chatBadge.classList.toggle("on", n > 0);
  }

  // ---------- names (connected people only; fetched from the profile, cached in this browser) ----------
  const nameCache = (() => { try { return JSON.parse(localStorage.getItem(LS_NAMES) || "{}") || {}; } catch (e) { return {}; } })();
  const nameFresh = (e) => !!e && Date.now() < e.x; // e = { n: name | absent, x: expires-at (ms) }
  let nameSaveTimer = 0;
  const saveNames = () => {
    clearTimeout(nameSaveTimer);
    nameSaveTimer = setTimeout(() => {
      for (const k of Object.keys(nameCache)) if (!nameFresh(nameCache[k])) delete nameCache[k];
      try { localStorage.setItem(LS_NAMES, JSON.stringify(nameCache)); } catch (e) { /* ignore */ }
    }, 500);
  };
  for (const [k, e] of Object.entries(nameCache)) if (nameFresh(e) && e.n) chat.names[k] = e.n;
  // Forget the name of anyone who is not (or no longer) connected.
  function purgeStrangers() {
    let dirty = false;
    for (const k of Object.keys(nameCache)) if (!isConnected(chat.convs[k])) { delete nameCache[k]; delete chat.names[k]; dirty = true; }
    for (const k of Object.keys(chat.names)) if (!isConnected(chat.convs[k])) delete chat.names[k];
    if (dirty) saveNames();
  }

  // "Last online" for the chat header (connected people only), from the same profile response. Memory only.
  const seenFresh = (u) => !!chat.seen[u] && Date.now() - chat.seen[u].at < SEEN_TTL_MS;
  function agoText(iso) {
    const t = typeof iso === "number" ? (iso < 1e12 ? iso * 1000 : iso) : Date.parse(iso); if (!t) return "";
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 2) return "just now";
    const n = (v, w) => `${v} ${w}${v === 1 ? "" : "s"} ago`;
    return m < 60 ? n(m, "minute") : m < 1440 ? n(Math.floor(m / 60), "hour") : m < 10080 ? n(Math.floor(m / 1440), "day") : m < 43200 ? n(Math.floor(m / 10080), "week") : m < 525600 ? n(Math.floor(m / 43200), "month") : n(Math.floor(m / 525600), "year");
  }
  function noteSeen(u, p) {
    const a = (p && p.account) || {};
    chat.seen[u] = { text: (p && p.lastlogin_display) || agoText((p && p.lastlogin) || a.last_login), at: Date.now() };
  }
  // Queue a profile lookup for a connected person; needSeen: also record "last online".
  function wantName(u, front, needSeen) {
    if (!isConnected(chat.convs[u])) return;
    const staleSeen = !!needSeen && !seenFresh(u);
    if (staleSeen) chat.seenWanted.add(u);
    if ((chat.names[u] || nameFresh(nameCache[u])) && !staleSeen) return;
    if (chat.nameQueue.includes(u) || chat.nameCur === u) return;
    if (front) chat.nameQueue.unshift(u); else chat.nameQueue.push(u);
    if (chat.nameBusy) return;
    chat.nameBusy = true;
    (async () => {
      while (chat.nameQueue.length) {
        const id = chat.nameQueue.shift();
        chat.nameCur = id;
        try {
          const p = await fetchJson(`/account/profile/${id}`);
          if (!isConnected(chat.convs[id])) { chat.seenWanted.delete(id); chat.nameCur = null; continue; } // no longer connected: keep nothing
          if (chat.seenWanted.delete(id)) { noteSeen(id, p); repaintChat(); }
          if (chat.names[id]) { chat.nameCur = null; await sleep(150); continue; }
          const a = (p && p.account) || {};
          const nm = [a.first_name, a.last_name].filter(Boolean).join(" ");
          const life = Math.round(Math.random() * NAME_MAX_TTL);
          if (nm) { chat.names[id] = nm; nameCache[id] = { n: nm, x: Date.now() + life }; repaintChat(); }
          else if (!nameFresh(nameCache[id])) nameCache[id] = { x: Date.now() + NAME_FAIL_TTL };
          saveNames();
        } catch (e) { if (chat.seenWanted.delete(id)) noteSeen(id, null); }
        chat.nameCur = null;
        await sleep(150);
      }
      chat.nameBusy = false;
    })();
  }

  // ---------- loading the conversations ----------
  function startChat() { if (chat.started) return; chat.started = true; refreshChats(); }
  async function refreshChats(force) {
    if (chat.inflight) return force ? chat.inflight.then(() => refreshChats(true)) : chat.inflight;
    if (!force && chat.loaded && Date.now() - chat.fetchedAt < CHAT_FRESH_MS) return;
    chat.inflight = refreshChatsNow().finally(() => { chat.inflight = null; });
    return chat.inflight;
  }
  async function refreshChatsNow() {
    try {
      const data = await fetchJson("/inbox/conversation/?type=1");
      if (!data || typeof data !== "object") return;
      chat.convs = data; chat.loaded = true; chat.fetchedAt = Date.now();
    } catch (e) { return; }
    purgeStrangers();
    let dirty = false;
    Object.values(chat.convs).forEach((c) => {
      if (!c || !c.username) return;
      if (c.read !== false && readSigs[c.username]) { delete readSigs[c.username]; dirty = true; }
    });
    if (dirty) saveReadSigs();
    repaintChat();
    chat.open.forEach((o) => { if (!o.min && unreadOf(chat.convs[o.u]) && document.visibilityState !== "hidden") markRead(o.u); });
  }
  function repaintChat() { paintBadge(); if (chat.listOpen) renderChatList(); syncWindows(); syncMsgBtn(); }

  async function markRead(u) {
    const c = chat.convs[u]; if (!c || !unreadOf(c)) return;
    readSigs[u] = convSig(c); saveReadSigs(); repaintChat();
    try { await postJson("/inbox/readmsg/", { sent_from: c.profile_id }); }
    catch (e) { delete readSigs[u]; saveReadSigs(); repaintChat(); }
  }
  async function sendChat(u, text) {
    const c = chat.convs[u];
    if (!c || !text.trim()) return;
    if (!canSend(c)) throw new Error("not connected");
    await postJson("/inbox/cr_message/", { sent_to: c.profile_id, message_type: 2, message: text });
    c.messages = [{ text, from: false, to: true, messagetime: "just now" }, ...(c.messages || [])];
    c.read = true; readSigs[u] = convSig(c); saveReadSigs(); repaintChat();
    setTimeout(() => refreshChats(true), 800);
  }

  // ---------- windows ----------
  function openChat(u) {
    if (!chat.convs[u]) return;
    chat.open = chat.open.filter((o) => o.u !== u);
    chat.open.unshift({ u, min: false });
    chat.open = chat.open.slice(0, CHAT_MAX_WINDOWS);
    saveChats(); wantName(u, true, true); syncWindows(); markRead(u);
    const w = chat.wins.get(u); if (w && w.input && w.input.focus && !w.input.disabled) w.input.focus();
  }
  function closeChat(u) { chat.open = chat.open.filter((o) => o.u !== u); saveChats(); syncWindows(); }
  function toggleMin(u) {
    const o = chat.open.find((x) => x.u === u); if (!o) return;
    o.min = !o.min; saveChats();
    const w = chat.wins.get(u); if (w && !o.min) w.pending = true;
    syncWindows();
    if (!o.min) { markRead(u); wantName(u, true, true); }
  }

  // ----- the conversation list (the 💬 button)
  let nameIO = null, nameSeen = 0;
  const nameRows = new WeakMap();
  function nameWatch(item, u) {
    if (!isConnected(chat.convs[u]) || chat.names[u]) return;
    if (typeof IntersectionObserver === "undefined") { if (nameSeen++ < 15) wantName(u); return; }
    nameRows.set(item, u); nameIO.observe(item);
  }
  function renderChatList() {
    if (!ui.chatItems) return;
    nameSeen = 0;
    if (typeof IntersectionObserver !== "undefined") {
      if (nameIO) nameIO.disconnect();
      nameIO = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { wantName(nameRows.get(en.target)); nameIO.unobserve(en.target); } }), { root: ui.chatItems });
    }
    const q = (ui.chatFilter.value || "").trim().toLowerCase();
    const rows = Object.values(chat.convs).filter(listable)
      .filter((c) => !q || c.username.toLowerCase().includes(q) || chatName(c.username).toLowerCase().includes(q))
      .sort((a, b) => (unreadOf(b) ? 1 : 0) - (unreadOf(a) ? 1 : 0));
    ui.chatItems.replaceChildren(...(rows.length ? rows.map((c) => {
      const last = (c.messages || [])[0];
      const pic = isConnected(c) ? imageUrl(c.profile_pic_url) : null; // no photo for someone you are not connected with
      const item = el("div", { className: "citem" + (unreadOf(c) ? " unread" : "") },
        pic ? el("img", { className: "avatar", src: pic, alt: "", loading: "lazy" }) : el("div", { className: "avatar" }),
        el("div", { className: "t" }, el("div", { className: "n", textContent: chatName(c.username) }),
          el("div", { className: "s", textContent: last ? (last.from ? "" : "You: ") + String(last.text || "").replace(/\s+/g, " ") : "" })),
        unreadOf(c) ? el("span", { className: "dot" }) : document.createTextNode(""));
      item.onclick = () => openChat(c.username);
      nameWatch(item, c.username);
      return item;
    }) : [el("div", { className: "note", textContent: chat.loaded ? "No conversations." : "Loading…" })]));
  }
  function setChatList(on) {
    chat.listOpen = on;
    ui.chatList.classList.toggle("open", on);
    if (on) { renderChatList(); chat.started = true; refreshChats(); if (ui.chatFilter.focus) ui.chatFilter.focus(); }
  }

  // ----- chat windows (one per person, docked along the bottom)
  function makeWin(u) {
    const name = el("span", { className: "wn" });
    const seen = el("span", { className: "ws" });
    const dot = el("span", { className: "dot" });
    const min = el("button", { textContent: "–", title: "Minimise" });
    const close = el("button", { textContent: "✕", title: "Close" });
    const head = el("div", { className: "wh" }, dot, el("div", { className: "wt" }, name, seen), el("span", { className: "wsp" }), min, close);
    const body = el("div", { className: "wb" });
    const input = el("textarea", { placeholder: "Write a message…", rows: 1 });
    const send = el("button", { className: "act", textContent: "Send" });
    const err = el("div", { className: "note err" });
    const foot = el("div", { className: "wf" }, input, send);
    const note = el("div", { className: "note" });
    const root = el("div", { className: "cwin ovl" }, head, body, err, foot, note);
    // The name opens the profile (new tab) only for a connected person; elsewhere on the title bar minimises / expands.
    name.onclick = (e) => { e.stopPropagation(); if (isConnected(chat.convs[u])) window.open(`${location.origin}/member/${u}`, "_blank", "noopener"); };
    head.onclick = (e) => { if (e.target === min || e.target === close) return; toggleMin(u); };
    min.onclick = () => toggleMin(u);
    close.onclick = () => closeChat(u);
    const doSend = async () => {
      const text = input.value; if (!text.trim() || send.disabled || !canSend(chat.convs[u])) return;
      send.disabled = true; err.textContent = "";
      try { await sendChat(u, text); input.value = ""; }
      catch (e) { err.textContent = "Could not send: " + e.message; }
      send.disabled = !canSend(chat.convs[u]);
    };
    send.onclick = doSend;
    input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doSend(); } };
    input.onfocus = () => markRead(u);
    return { u, root, name, seen, dot, body, input, send, foot, note, sig: "" };
  }
  function syncWindows() {
    if (!ui.chatDock) return;
    chat.open.forEach((o) => {
      let w = chat.wins.get(o.u);
      if (!w) { w = makeWin(o.u); chat.wins.set(o.u, w); wantName(o.u, true, true); }
      const c = chat.convs[o.u];
      const ok = canSend(c);
      w.root.classList.toggle("min", !!o.min);
      w.name.textContent = chatName(o.u);
      w.name.title = isConnected(c) ? "Open profile" : "";
      w.name.classList.toggle("link", isConnected(c));
      const seenText = isConnected(c) ? (chat.seen[o.u] || {}).text : "";
      w.seen.textContent = seenText ? "Last online: " + seenText : "";
      w.seen.style.display = seenText ? "" : "none";
      w.dot.style.display = unreadOf(c) ? "inline-block" : "none";
      w.foot.style.display = c ? "" : "none";
      w.input.disabled = !ok; w.send.disabled = !ok;
      w.input.placeholder = ok ? "Write a message…" : "Messaging is off";
      w.note.textContent = c && !ok ? NOT_CONNECTED : "";
      w.note.className = "note" + (c && !ok ? " yellow" : "");
      w.note.style.display = w.note.textContent ? "" : "none";
      const sig = c ? (c.messages || []).length + "|" + ((c.messages || [])[0] || {}).text + "|" + ((c.messages || [])[0] || {}).messagetime : "";
      if (c && sig !== w.sig) {
        const stick = w.sig === "" || w.body.scrollTop + w.body.clientHeight >= w.body.scrollHeight - 24;
        w.sig = sig;
        const nodes = [];
        [...(c.messages || [])].reverse().forEach((m) => { // the site gives newest first
          const side = m.from ? "them" : "me";
          nodes.push(el("div", { className: "msg " + side, textContent: m.text }), el("div", { className: "mt " + side, textContent: m.messagetime || "" }));
        });
        w.body.replaceChildren(...(nodes.length ? nodes : [el("div", { className: "note", textContent: "No messages yet." })]));
        if (stick) w.pending = true;
      }
    });
    chat.wins.forEach((w, u) => { if (!chat.open.some((o) => o.u === u)) chat.wins.delete(u); });
    const want = chat.open.map((o) => chat.wins.get(o.u)).filter(Boolean);
    const same = ui.chatDock.children.length === want.length && want.every((w, i) => ui.chatDock.children[i] === w.root);
    if (!same) ui.chatDock.replaceChildren(...want.map((w) => w.root));
    chat.open.forEach((o) => {
      const w = chat.wins.get(o.u);
      if (!w || !w.pending || o.min) return;
      w.pending = false;
      const down = () => { w.body.scrollTop = w.body.scrollHeight; };
      down();
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(down);
    });
  }

  // "Message" button on a member's profile page: only for someone you are connected with and already talk to.
  function syncMsgBtn() {
    if (!ui.msgBtn) return;
    const id = getMemberId();
    const c = id ? chat.convs[id] : null;
    ui.msgBtn.classList.toggle("on", !!c && id !== myUsername() && listable(c) && isConnected(c));
  }

  // ---------- the page UI ----------
  const STYLE = `
    :host { all: initial; }
    :host { --bg:#fff; --fg:#222; --muted:#666; --line2:#eee; --field-bg:#fff; --field-bd:#bbb; --accent:#7b2d8e; --accent-fg:#fff;
      --soft:#f6eefa; --soft-fg:#7b2d8e; --thumb-bg:#eee; --yel-bg:#fff4cc; --yel-fg:#5f4300; --yel-bd:#e0a800; }
    .chatfab { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; background: var(--accent); color: var(--accent-fg); border: 0; border-radius: 24px;
      padding: 9px 14px; font: 600 16px system-ui, sans-serif; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
    .msgfab { right: 74px; font-size: 14px; display: none; } .msgfab.on { display: block; }
    .badge { position: absolute; top: -5px; right: -3px; min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box; border-radius: 9px; background: #e53935;
      color: #fff; font: 700 11px/18px system-ui; text-align: center; display: none; } .badge.on { display: block; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: #e53935; flex: none; display: inline-block; }
    .avatar { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; background: var(--thumb-bg); flex: none; }
    .clist { position: fixed; right: 16px; bottom: 64px; z-index: 2147483647; width: 310px; max-height: 65vh; display: none; flex-direction: column; background: var(--bg);
      color: var(--fg); border-radius: 10px; box-shadow: 0 4px 20px rgba(0,0,0,.35); font: 13px/1.4 system-ui, sans-serif; }
    .clist.open { display: flex; }
    .clist .ch { padding: 10px 12px 4px; font-weight: 700; font-size: 15px; }
    .clist input { margin: 4px 10px 6px; padding: 6px 10px; border: 1px solid var(--field-bd); border-radius: 16px; font: 13px system-ui; background: var(--field-bg); color: var(--fg); }
    .clist .cl { overflow: auto; padding-bottom: 6px; }
    .citem { display: flex; gap: 9px; padding: 7px 12px; cursor: pointer; align-items: center; } .citem:hover { background: var(--soft); }
    .citem .t { flex: 1; min-width: 0; } .citem .n { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .citem .s { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .citem.unread .n, .citem.unread .s { font-weight: 700; color: var(--fg); }
    .cdock { position: fixed; bottom: 0; right: 340px; z-index: 2147483646; display: flex; flex-direction: row-reverse; gap: 10px; align-items: flex-end; pointer-events: none; }
    .cwin { pointer-events: auto; width: 280px; background: var(--bg); color: var(--fg); border-radius: 10px 10px 0 0; box-shadow: 0 2px 14px rgba(0,0,0,.35);
      display: flex; flex-direction: column; font: 13px/1.4 system-ui, sans-serif; }
    .cwin .wh { display: flex; align-items: center; gap: 6px; padding: 7px 8px; background: var(--accent); color: var(--accent-fg); border-radius: 10px 10px 0 0; cursor: pointer; }
    .cwin .wh .wt { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; line-height: 1.25; }
    .cwin .wh .wsp { flex: 1; }
    .cwin .wh .wn { max-width: 100%; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cwin .wh .wn.link { cursor: pointer; } .cwin .wh .wn.link:hover { text-decoration: underline; }
    .cwin .wh .ws { font-size: 11px; font-weight: 400; opacity: .85; white-space: nowrap; }
    .cwin .wh button { background: none; border: 0; color: inherit; cursor: pointer; font: 700 14px system-ui; padding: 0 4px; }
    .cwin .wb { height: 270px; overflow: auto; padding: 8px; display: flex; flex-direction: column; gap: 3px; }
    .cwin.min .wb, .cwin.min .wf, .cwin.min .note { display: none !important; }
    .msg { max-width: 82%; padding: 6px 10px; border-radius: 15px; white-space: pre-wrap; word-break: break-word; }
    .msg.them { align-self: flex-start; background: var(--soft); color: var(--fg); border-bottom-left-radius: 4px; }
    .msg.me { align-self: flex-end; background: var(--accent); color: var(--accent-fg); border-bottom-right-radius: 4px; }
    .mt { font-size: 10px; color: var(--muted); margin: 0 6px 5px; } .mt.them { align-self: flex-start; } .mt.me { align-self: flex-end; }
    .cwin .wf { display: flex; gap: 6px; padding: 6px; border-top: 1px solid var(--line2); align-items: flex-end; }
    .cwin textarea { flex: 1; resize: none; height: 34px; padding: 6px 9px; border: 1px solid var(--field-bd); border-radius: 12px; font: 13px system-ui; background: var(--field-bg); color: var(--fg); }
    .cwin textarea:disabled { opacity: .6; cursor: not-allowed; }
    button.act { margin: 2px 4px 2px 0; padding: 5px 10px; border: 1px solid var(--soft-fg); background: var(--soft); color: var(--soft-fg); border-radius: 6px; cursor: pointer; font: 600 12px system-ui; }
    button.act:disabled { opacity: .5; cursor: not-allowed; }
    .note { padding: 6px 10px; color: var(--muted); font-size: 12px; }
    .note.err { color: #b00020; }
    .note.yellow { background: var(--yel-bg); color: var(--yel-fg); border-left: 4px solid var(--yel-bd); font-weight: 600; }
    .toast { position: fixed; right: 16px; bottom: 70px; z-index: 2147483647; max-width: 300px; padding: 9px 12px; border-radius: 8px; background: var(--bg); color: var(--fg);
      border: 1px solid var(--soft-fg); box-shadow: 0 4px 16px rgba(0,0,0,.35); font: 13px/1.4 system-ui, sans-serif; display: none; } .toast.on { display: block; }
  `;

  function buildChat(root) {
    ui.chatBadge = el("span", { className: "badge" });
    const fab = el("button", { className: "chatfab", textContent: "💬", title: "Chats" }, ui.chatBadge);
    fab.onclick = () => setChatList(!chat.listOpen);
    ui.chatFilter = el("input", { type: "text", placeholder: "Search chats…" });
    ui.chatFilter.oninput = renderChatList;
    ui.chatItems = el("div", { className: "cl" });
    ui.chatList = el("div", { className: "clist ovl" }, el("div", { className: "ch" }, el("span", { textContent: "Chats" })), ui.chatFilter, ui.chatItems);
    ui.chatDock = el("div", { className: "cdock" });
    ui.toast = el("div", { className: "toast ovl" });
    ui.msgBtn = el("button", { className: "chatfab msgfab", textContent: "✉ Message", title: "Open your chat with this person" });
    ui.msgBtn.onclick = () => {
      const id = getMemberId(); if (!id || !listable(chat.convs[id]) || !isConnected(chat.convs[id])) return;
      setChatList(false); openChat(id);
    };
    root.append(ui.chatDock, ui.chatList, ui.toast, ui.msgBtn, fab);
    // a click outside the chat list (and its 💬 button) closes it; chat windows stay open
    document.addEventListener("pointerdown", (e) => {
      if (!chat.listOpen) return;
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(ui.chatList) || path.includes(fab)) return;
      setChatList(false);
    }, true);
    // 60 s while the list or a window is open; otherwise every 5 min (just the unread badge)
    let lastPoll = Date.now();
    setInterval(() => {
      if (!chat.started || document.visibilityState === "hidden") return;
      const busy = chat.listOpen || chat.open.length > 0;
      if (Date.now() - lastPoll < (busy ? CHAT_POLL_MS : CHAT_IDLE_POLL_MS) - 2000) return;
      lastPoll = Date.now(); refreshChats();
    }, CHAT_POLL_MS);
    document.addEventListener("visibilitychange", () => { if (chat.started && document.visibilityState === "visible") refreshChats(); });
  }
  function ensureHost() {
    if (host && host.isConnected) return host;
    host = el("div");
    const root = host.attachShadow({ mode: "open" });
    root.append(el("style", { textContent: STYLE }));
    buildChat(root);
    document.documentElement.append(host);
    return host;
  }

  // The site is a single-page app: watch for URL changes.
  function update() {
    ensureHost();
    syncMsgBtn();
    if (!chat.started && !chat.startTimer) chat.startTimer = setTimeout(startChat, 600);
  }
  setInterval(update, 800);
  update();
})();
