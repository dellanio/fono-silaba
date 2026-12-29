// Este documento não carrega o consultório, fontes ou recursos de terceiros.
const query = new URLSearchParams(location.search)
history.replaceState(null, '', '/api/calendar/callback')
const state = query.get('state')
const code = query.get('code')
if (!code || !state || query.has('error')) {
  location.replace('/#agenda-cancelada')
} else {
  fetch('/api/calendar/finish', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Fono': '1' },
    body: JSON.stringify({ code, state }),
    signal: AbortSignal.timeout(24000),
  })
    .then((response) =>
      location.replace(response.ok ? '/#agenda-conectada' : '/#agenda-falhou'),
    )
    .catch(() => location.replace('/#agenda-falhou'))
}
