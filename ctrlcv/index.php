<?php
session_start();

define('PASSWORD', 'htdohk');
define('DATA_FILE', __DIR__ . '/clipboard.txt');

// --- API Layer ---
$action = $_GET['action'] ?? '';

if ($action !== '') {
    header('Content-Type: application/json');

    if ($action === 'auth') {
        $input = json_decode(file_get_contents('php://input'), true);
        if (($input['password'] ?? '') === PASSWORD) {
            $_SESSION['authed'] = true;
            echo json_encode(['ok' => true]);
        } else {
            http_response_code(401);
            echo json_encode(['ok' => false, 'msg' => 'Wrong password']);
        }
        exit;
    }

    if (empty($_SESSION['authed'])) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'msg' => 'Unauthorized']);
        exit;
    }

    if ($action === 'load') {
        $content = file_exists(DATA_FILE) ? file_get_contents(DATA_FILE) : '';
        echo json_encode(['ok' => true, 'content' => $content]);
        exit;
    }

    if ($action === 'save') {
        $input = json_decode(file_get_contents('php://input'), true);
        $result = file_put_contents(DATA_FILE, $input['content'] ?? '', LOCK_EX);
        if ($result === false) {
            http_response_code(500);
            echo json_encode(['ok' => false, 'msg' => 'Write failed']);
        } else {
            echo json_encode(['ok' => true]);
        }
        exit;
    }

    http_response_code(400);
    echo json_encode(['ok' => false, 'msg' => 'Unknown action']);
    exit;
}

// --- HTML Page ---
$authed = !empty($_SESSION['authed']);
?>
<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>ctrlcv</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }

  html, body {
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: #0f0f0f;
    color: #e0e0e0;
  }

  /* Auth screen */
  #auth-screen {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
  }
  #auth-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 100%;
    max-width: 280px;
    padding: 0 20px;
  }
  #auth-input {
    width: 100%;
    padding: 10px 14px;
    font-size: 16px;
    background: #1a1a1a;
    color: #e0e0e0;
    border: 1px solid #333;
    border-radius: 6px;
    outline: none;
    letter-spacing: 2px;
    text-align: center;
  }
  #auth-input:focus { border-color: #555; }
  #auth-btn {
    width: 100%;
    padding: 10px;
    font-size: 15px;
    background: #2a2a2a;
    color: #e0e0e0;
    border: 1px solid #444;
    border-radius: 6px;
    cursor: pointer;
  }
  #auth-btn:hover { background: #333; }
  #auth-err {
    font-size: 13px;
    color: #e07070;
    text-align: center;
    min-height: 18px;
  }

  /* Editor screen */
  #editor-screen {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  #editor {
    flex: 1;
    width: 100%;
    padding: 16px;
    font-size: 15px;
    line-height: 1.6;
    background: #0f0f0f;
    color: #e0e0e0;
    border: none;
    outline: none;
    resize: none;
    font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace;
  }
  #toolbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    padding: 10px 16px;
    border-top: 1px solid #1e1e1e;
    background: #0f0f0f;
  }
  #status {
    font-size: 12px;
    color: #555;
    transition: opacity 0.4s;
    flex: 1;
  }
  #save-btn {
    padding: 7px 20px;
    font-size: 14px;
    background: #1e1e1e;
    color: #bbb;
    border: 1px solid #333;
    border-radius: 5px;
    cursor: pointer;
    white-space: nowrap;
  }
  #save-btn:hover { background: #2a2a2a; color: #eee; }
  #save-btn:active { background: #333; }

  .hidden { display: none !important; }
</style>
</head>
<body>

<!-- Auth Screen -->
<div id="auth-screen"<?php if ($authed) echo ' class="hidden"'; ?>>
  <div id="auth-box">
    <input id="auth-input" type="password" placeholder="password" autocomplete="off" autofocus>
    <button id="auth-btn">Enter</button>
    <div id="auth-err"></div>
  </div>
</div>

<!-- Editor Screen -->
<div id="editor-screen"<?php if (!$authed) echo ' class="hidden"'; ?>>
  <textarea id="editor" placeholder="Paste or type here..."></textarea>
  <div id="toolbar">
    <span id="status"></span>
    <button id="save-btn">Save</button>
  </div>
</div>

<script>
const DEBOUNCE_MS = 1500;

const authScreen  = document.getElementById('auth-screen');
const editorScreen = document.getElementById('editor-screen');
const authInput   = document.getElementById('auth-input');
const authBtn     = document.getElementById('auth-btn');
const authErr     = document.getElementById('auth-err');
const editor      = document.getElementById('editor');
const saveBtn     = document.getElementById('save-btn');
const statusEl    = document.getElementById('status');

let debounceTimer = null;
let statusTimer   = null;

function setStatus(msg, permanent) {
  clearTimeout(statusTimer);
  statusEl.style.opacity = '1';
  statusEl.textContent = msg;
  if (!permanent) {
    statusTimer = setTimeout(() => {
      statusEl.style.opacity = '0';
      setTimeout(() => { statusEl.textContent = ''; }, 400);
    }, 2500);
  }
}

async function apiCall(action, body) {
  const res = await fetch('?action=' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return res.json();
}

async function loadContent() {
  try {
    const res = await fetch('?action=load');
    const data = await res.json();
    if (data.ok) {
      editor.value = data.content;
    }
  } catch (e) {
    setStatus('Load failed', false);
  }
}

async function saveContent() {
  setStatus('Saving...', true);
  try {
    const data = await apiCall('save', { content: editor.value });
    if (data.ok) {
      setStatus('Saved', false);
    } else {
      setStatus('Save failed', false);
    }
  } catch (e) {
    setStatus('Save failed', false);
  }
}

function scheduleAutoSave() {
  clearTimeout(debounceTimer);
  setStatus('Unsaved changes', true);
  debounceTimer = setTimeout(saveContent, DEBOUNCE_MS);
}

// Auth
async function doAuth() {
  authErr.textContent = '';
  const pw = authInput.value.trim();
  if (!pw) return;
  try {
    const data = await apiCall('auth', { password: pw });
    if (data.ok) {
      authScreen.classList.add('hidden');
      editorScreen.classList.remove('hidden');
      editor.focus();
      loadContent();
    } else {
      authErr.textContent = 'Wrong password';
      authInput.value = '';
      authInput.focus();
    }
  } catch (e) {
    authErr.textContent = 'Network error';
  }
}

authBtn.addEventListener('click', doAuth);
authInput.addEventListener('keydown', e => { if (e.key === 'Enter') doAuth(); });

// Editor
editor.addEventListener('input', scheduleAutoSave);
saveBtn.addEventListener('click', () => {
  clearTimeout(debounceTimer);
  saveContent();
});

// Load on init if already authed
<?php if ($authed): ?>
loadContent();
editor.focus();
<?php endif; ?>
</script>
</body>
</html>
