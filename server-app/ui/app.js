// The status window. All it can do is call the app's own commands (capabilities/default.json).
const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

const LABELS = {
  starting: 'Starting…',
  running: 'Running',
  stopping: 'Stopping…',
  stopped: 'Stopped',
  error: 'Not running'
};

let portEdited = false;

async function refresh() {
  let s;
  try {
    s = await invoke('status');
  } catch (e) {
    return;
  }
  $('status-card').dataset.state = s.state;
  $('state-text').textContent = s.state === 'running' ? `Running on port ${s.port}` : LABELS[s.state] || s.state;
  $('message').textContent = s.message || '';
  $('message').hidden = !s.message;
  $('open').disabled = s.state !== 'running';
  $('local-url').textContent = s.localUrl;
  $('lan-url').textContent = s.lanUrl || 'Not connected to a network';
  $('data-dir').textContent = s.dataDir;
  $('version').textContent = `Version ${s.version}`;
  $('autostart').checked = s.autostart;
  if (!portEdited) $('port').value = s.port;
}

$('open').addEventListener('click', () => invoke('open_plinthio'));
$('data').addEventListener('click', () => invoke('open_data_folder'));
$('logs').addEventListener('click', () => invoke('open_logs'));
$('restart').addEventListener('click', async () => {
  await invoke('restart_server');
  refresh();
});
$('autostart').addEventListener('change', async (e) => {
  try {
    e.target.checked = await invoke('set_autostart', { enabled: e.target.checked });
  } catch (err) {
    e.target.checked = !e.target.checked;
  }
});
$('port').addEventListener('input', () => { portEdited = true; });
$('port-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const port = Number($('port').value);
  $('port-error').hidden = true;
  try {
    await invoke('set_port', { port });
    portEdited = false;
    refresh();
  } catch (err) {
    $('port-error').textContent = String(err);
    $('port-error').hidden = false;
  }
});

if (navigator.userAgent.includes('Windows')) $('where').textContent = 'system tray';
refresh();
setInterval(refresh, 2000);
