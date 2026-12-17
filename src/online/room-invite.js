import { getLanguage, translate, setLabel } from '../ui/language.js';

export function normalizeOnlineHost(raw) {
  const text = (raw ?? '').trim();
  if (!text) return '';
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const stripped = hasScheme ? text : text.replace(/\/.*$/, '');
  const needsPort = !hasScheme && !/:\d+$/.test(stripped) &&
    (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(stripped) || /^\[[^\]]+\]$/.test(stripped) || stripped.toLowerCase() === 'localhost');
  const candidate = hasScheme ? text : 'http://' + stripped + (needsPort ? ':8787' : '');
  let parsed;
  try { parsed = new URL(candidate); }
  catch { throw new Error('房主地址格式无效，例如 26.1.2.3 或 192.168.1.5:8787。'); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('房主地址仅支持 http 或 https。');
  return parsed.origin;
}

async function copyOnlineText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch {}
  const box = document.createElement('textarea');
  try {
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    (document.querySelector('dialog[open]#onlineDialog') ?? document.body).append(box);
    box.select();
    return document.execCommand('copy');
  } catch { return false; }
  finally { box.remove(); }
}

function localOnly(url) {
  return /^(localhost|127\.[\d.]+|0\.0\.0\.0|\[::1\]|\[::\])$/i.test(url.hostname);
}

// Use the address the guest actually reached, even behind a proxy or a port mapping.
function addressChoices(session) {
  const origin = session.origin || location.origin;
  if (!session.ownedHost && /^https?:/.test(origin) && !localOnly(new URL(origin))) {
    return [new Option(origin, origin)];
  }
  return (session.hostAddresses ?? []).map(item =>
    new Option(item.address + ':' + item.port + ' · ' + translate(item.label), item.url));
}

export function createRoomInvite(ui) {
  const { onlineAddress:select, onlineCustomAddress:input, onlineInvite:link, onlineCopyIP:ip,
    onlineCopyAddress:address, onlineHostHint:hint, onlineInviteFallback:fallback } = ui;
  let room, addresses, language, chosen, timer, generation = 0;
  function reset() {
    generation++;
    clearTimeout(timer);
    fallback.hidden = true;
    setLabel(link, '复制邀请链接');
    setLabel(ip, chosen && !/^[\d.]+$|^\[/.test(chosen.hostname) ? '复制域名' : '复制 IP');
    setLabel(address, '复制地址');
  }

  function update() {
    input.hidden = Boolean(select.value);
    const raw = select.value || input.value.trim();
    chosen = null;
    let problem = '';
    try {
      if (!raw) problem = '请填写好友可访问的房主地址。';
      else {
        const url = new URL(normalizeOnlineHost(raw));
        if (localOnly(url)) problem = '本机地址仅能在本机使用，请更换地址。';
        else chosen = url;
      }
    } catch (error) { problem = error.message; }
    setLabel(hint, problem);
    hint.hidden = !problem;
    link.disabled = ip.disabled = address.disabled = !chosen;
    reset();
  }

  async function copy(button) {
    if (!chosen || !room) return;
    const plain = chosen.protocol === 'http:' && chosen.port ? chosen.host : chosen.origin;
    const value = button === link ? chosen.origin + '/#room=' + room.state.code :
      button === ip ? chosen.hostname.replace(/^\[|\]$/g, '') : plain;
    reset();
    const request = generation;
    const ok = await copyOnlineText(value);
    if (request !== generation) return;
    if (ok) {
      setLabel(button, '已复制');
      timer = setTimeout(reset, 2200);
    } else {
      fallback.textContent = value;
      fallback.hidden = false;
    }
  }

  select.addEventListener('change', () => {
    update();
    if (!input.hidden) input.focus();
  });
  input.addEventListener('input', update);
  for (const button of [link, ip, address]) button.addEventListener('click', () => void copy(button));

  return session => {
    if (room === session && addresses === session?.hostAddresses && language === getLanguage()) return;
    const fresh = room !== session;
    const sameAddresses = addresses === session?.hostAddresses;
    language = getLanguage();
    room = session;
    addresses = session?.hostAddresses;
    if (!session) { reset(); return; }
    const previous = select.value;
    const options = addressChoices(session);
    if (fresh) input.value = '';
    select.replaceChildren(...options, new Option(translate('自定义地址'), ''));
    if (!fresh && (sameAddresses || input.value || options.some(item => item.value === previous))) select.value = previous;
    update();
  };
}
