const $ = id => document.getElementById(id);

const startBtn = $('startBtn');
const speedEl = $('speed');
const downloadEl = $('download');
const uploadEl = $('upload');
const pingEl = $('ping');
const jitterEl = $('jitter');
const statusEl = $('status');
const messageEl = $('message');
const historyEl = $('history');

const DOWNLOAD_URL = 'https://speed.cloudflare.com/__down?bytes=25000000';
const UPLOAD_URL = 'https://speed.cloudflare.com/__up';

function updateGauge(value) {
  const percentage = Math.min(100, Math.max(0, value));
  document.querySelector('.speed-ring')
    .style.setProperty('--progress', percentage + '%');
}

function showSpeed(value, label) {
  speedEl.textContent = Number(value).toFixed(2);
  $('speedLabel').textContent = label;
  updateGauge(value);
}

function calculateJitter(values) {
  if (values.length < 2) return 0;
  let differences = values.slice(1).map((v, i) =>
    Math.abs(v - values[i])
  );
  return differences.reduce((a,b) => a+b, 0) / differences.length;
}

async function measurePing() {
  const values = [];

  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    await fetch('https://speed.cloudflare.com/cdn-cgi/trace?test=' + Math.random(), {
      cache: 'no-store'
    });
    values.push(performance.now() - start);
  }

  return values;
}

async function measureDownload() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  const start = performance.now();

  try {
    const response = await fetch(
      DOWNLOAD_URL + '&t=' + Date.now(),
      {cache:'no-store', signal:controller.signal}
    );

    if (!response.ok) throw new Error('Download failed');

    const reader = response.body.getReader();
    let bytes = 0;
    let lastUpdate = start;
    let lastBytes = 0;
    let finalSpeed = 0;

    while (true) {
      const {done,value} = await reader.read();
      if (done) break;

      bytes += value.length;

      const now = performance.now();
      if (now - lastUpdate >= 250) {
        finalSpeed = ((bytes-lastBytes)*8)/(now-lastUpdate)*1000/1000000;
        showSpeed(finalSpeed,'DOWNLOAD SPEED');
        downloadEl.textContent = finalSpeed.toFixed(2);
        lastUpdate = now;
        lastBytes = bytes;
      }
    }

    const seconds = (performance.now()-start)/1000;
    if (seconds <= 0 || bytes === 0) throw new Error('No download data');

    return bytes*8/seconds/1000000;
  } finally {
    clearTimeout(timer);
  }
}

async function measureUpload() {
  const bytes = 5000000;
  const data = new Uint8Array(bytes);
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),18000);

  try {
    const response = await fetch(UPLOAD_URL,{
      method:'POST',
      body:data,
      cache:'no-store',
      signal:controller.signal
    });

    if (!response.ok) throw new Error('Upload failed');

    const seconds = (performance.now()-start)/1000;
    return bytes*8/seconds/1000000;
  } finally {
    clearTimeout(timer);
  }
}

function saveHistory(download,upload,ping) {
  const history = JSON.parse(localStorage.getItem('netHistory') || '[]');
  history.unshift({
    download:download.toFixed(2),
    upload:upload.toFixed(2),
    ping:ping.toFixed(1),
    date:new Date().toLocaleString()
  });

  localStorage.setItem('netHistory',JSON.stringify(history.slice(0,5)));
  renderHistory();
}

function renderHistory() {
  const history = JSON.parse(localStorage.getItem('netHistory') || '[]');

  if (!history.length) {
    historyEl.innerHTML = '<div class="empty-history">Your test history will appear here.</div>';
    return;
  }

  historyEl.innerHTML = history.map(item => `
    <div style="width:100%;padding:12px 0;border-bottom:1px solid var(--border);font-size:11px">
      <b>${item.download} Mbps ↓</b>
      &nbsp; ${item.upload} Mbps ↑
      &nbsp; ${item.ping} ms
      <p style="color:var(--muted);margin-top:6px">${item.date}</p>
    </div>
  `).join('');
}

async function startTest() {
  document.querySelector('.speed-ring').classList.add('testing');
  startBtn.disabled = true;
  statusEl.textContent = 'TESTING';
  messageEl.textContent = 'Measuring your connection...';

  downloadEl.textContent = '--';
  updateGauge(0);
  uploadEl.textContent = '--';
  pingEl.textContent = '--';
  jitterEl.textContent = '--';

  try {
    const pingValues = await measurePing();
    const avgPing = pingValues.reduce((a,b)=>a+b,0)/pingValues.length;
    const jitter = calculateJitter(pingValues);

    pingEl.textContent = avgPing.toFixed(1);
    jitterEl.textContent = jitter.toFixed(1);

    const download = await measureDownload();
    downloadEl.textContent = download.toFixed(2);

    showSpeed(download,'DOWNLOAD COMPLETE');
    downloadEl.textContent = download.toFixed(2);

    showSpeed(0,'UPLOADING');
    const upload = await measureUpload();
    showSpeed(upload,'UPLOAD COMPLETE');
    uploadEl.textContent = upload.toFixed(2);

    updateConnectionHealth(download, upload, avgPing, jitter);

    saveHistory(download,upload,avgPing);

    statusEl.textContent = 'COMPLETE';
    messageEl.textContent = 'Speed test completed successfully.';
  } catch (error) {
    console.error(error);
    statusEl.textContent = 'ERROR';
    messageEl.textContent = 'Test failed. Check your connection and try again.';
    $('speedLabel').textContent = 'TEST FAILED';
  } finally {
    document.querySelector('.speed-ring').classList.remove('testing');
    startBtn.disabled = false;
  }
}

startBtn.addEventListener('click',startTest);

$('themeToggle').addEventListener('click',()=>{
  document.body.classList.toggle('light');
  localStorage.setItem(
    'netTheme',
    document.body.classList.contains('light')?'light':'dark'
  );
});

if (localStorage.getItem('netTheme') === 'light') {
  document.body.classList.add('light');
}

$('connection').textContent = navigator.onLine ? 'Connected' : 'Offline';
$('network').textContent =
  navigator.connection?.effectiveType?.toUpperCase() || 'Not available';

window.addEventListener('online',()=>{
  $('connection').textContent='Connected';
});

window.addEventListener('offline',()=>{
  $('connection').textContent='Offline';
});

renderHistory();

// CONNECTION HEALTH ANALYZER
function updateConnectionHealth(download, upload, ping, jitter) {
  const card = document.getElementById('healthCard');
  if (!card) return;

  const title = document.getElementById('healthTitle');
  const desc = document.getElementById('healthDescription');
  const scoreEl = document.getElementById('healthScore');
  const bar = document.getElementById('healthBar');
  const status = document.getElementById('healthStatus');
  const icon = document.getElementById('healthIcon');

  const values = [download, upload, ping, jitter].map(Number);

  if (values.some(v => !Number.isFinite(v) || v < 0)) {
    title.textContent = 'Test incomplete';
    desc.textContent = 'Unable to analyze all connection results.';
    scoreEl.innerHTML = '--<small>/100</small>';
    status.textContent = 'INCOMPLETE';
    bar.style.width = '0%';
    card.dataset.health = 'unknown';
    return;
  }

  const [d, u, p, j] = values;

  // Quality scoring based on speed and connection stability
  const speedScore = Math.min(100, (Math.log10(1 + d) / Math.log10(101)) * 100);
  const uploadScore = Math.min(100, (Math.log10(1 + u) / Math.log10(51)) * 100);
  const pingScore = Math.max(0, 100 - Math.max(0, p - 10) * 1.5);
  const jitterScore = Math.max(0, 100 - j * 5);

  const score = Math.round(
    speedScore * 0.35 +
    uploadScore * 0.15 +
    pingScore * 0.30 +
    jitterScore * 0.20
  );

  let level;

  if (score >= 85) {
    level = ['excellent', 'Excellent', 'Your connection is performing exceptionally well.', '✦'];
  } else if (score >= 70) {
    level = ['good', 'Good', 'Your connection is performing well.', '✓'];
  } else if (score >= 50) {
    level = ['fair', 'Fair', 'Your connection is moderate and may fluctuate.', '◈'];
  } else if (score >= 30) {
    level = ['poor', 'Poor', 'Your connection may feel slow or unstable.', '⚠'];
  } else {
    level = ['very-poor', 'Very Poor', 'Your connection is currently very weak.', '!'];
  }

  card.dataset.health = level[0];
  title.textContent = level[1];
  desc.textContent = level[2];
  icon.textContent = level[3];
  scoreEl.innerHTML = `${score}<small>/100</small>`;
  bar.style.width = `${score}%`;
  status.textContent = level[1].toUpperCase();
}
