import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
  const provider = new ParhamChatViewProvider(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ParhamChatViewProvider.viewType,
      provider
    )
  );
}

export function deactivate() {}

class ParhamChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'parhamsCopilot.chatView';

  private _view?: vscode.WebviewView;
  private history: { role: 'user' | 'assistant'; text: string }[] = [];

  constructor(private readonly _extensionUri: vscode.Uri) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri]
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async message => {
      if (message.command === 'sendMessage') {
        const userText = String(message.text ?? '').trim();
        if (!userText) {
          return;
        }
        await this.handleUserMessage(userText);
      }
    });

    // Initial render of history (empty at first)
    this.postHistory();
  }

  private getHtml(_webview: vscode.Webview): string {
  return `<!DOCTYPE html>
<html>
  <head>
    <style>
      body {
        margin: 0;
        padding: 0;
        font-family: var(--vscode-font-family);
        font-size: 12px;
        background-color: var(--vscode-sideBar-background);
        color: var(--vscode-editor-foreground);
      }
      #messages {
        height: calc(100vh - 48px);
        overflow-y: auto;
        padding: 8px;
      }
      .msg {
        margin-bottom: 6px;
        max-width: 90%;
        padding: 6px 8px;
        border-radius: 4px;
        white-space: pre-wrap;
      }
      .msg-user {
        margin-left: auto;
        background-color: var(--vscode-editorWidget-background);
        border: 1px solid var(--vscode-editorWidget-border);
      }
      .msg-assistant {
        margin-right: auto;
        background-color: var(--vscode-input-background);
        border: 1px solid var(--vscode-input-border);
      }
      .msg-role {
        font-size: 10px;
        opacity: 0.7;
        margin-bottom: 2px;
      }
      #input-bar {
        display: flex;
        border-top: 1px solid var(--vscode-editorWidget-border);
        padding: 4px;
        box-sizing: border-box;
        height: 40px;
      }
      #input {
        flex: 1;
        font-size: 12px;
        padding: 2px 4px;
      }
      #send {
        margin-left: 4px;
        padding: 0 10px;
        font-size: 12px;
      }
    </style>
  </head>
  <body>
    <div id="messages"></div>
    <div id="input-bar">
      <input id="input" type="text" placeholder="Ask Parham Copilot..." />
      <button id="send">Send</button>
    </div>
    <script>
      const vscode = acquireVsCodeApi();
      const messagesDiv = document.getElementById('messages');
      const input = document.getElementById('input');
      const sendBtn = document.getElementById('send');

      function addMessage(role, text) {
        const wrapper = document.createElement('div');
        wrapper.className = 'msg ' + (role === 'user' ? 'msg-user' : 'msg-assistant');

        const roleDiv = document.createElement('div');
        roleDiv.className = 'msg-role';
        roleDiv.textContent = role === 'user' ? 'You' : 'Parham Copilot';

        const textDiv = document.createElement('div');
        textDiv.textContent = text;

        wrapper.appendChild(roleDiv);
        wrapper.appendChild(textDiv);
        messagesDiv.appendChild(wrapper);
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
      }

      function sendCurrentInput() {
        const text = input.value.trim();
        if (!text) return;
        // Only add once; extension will add assistant reply
        addMessage('user', text);
        vscode.postMessage({ command: 'sendMessage', text });
        input.value = '';
      }

      sendBtn.addEventListener('click', () => {
        sendCurrentInput();
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          sendCurrentInput();
        }
      });

      window.addEventListener('message', event => {
        const message = event.data;
        if (message.type === 'append') {
          // Only assistant messages come from extension
          addMessage(message.role, message.text);
        } else if (message.type === 'history') {
          messagesDiv.innerHTML = '';
          for (const item of message.items) {
            addMessage(item.role, item.text);
          }
        }
      });
    </script>
  </body>
</html>`;
}

  private async handleUserMessage(userText: string) {
  this.history.push({ role: 'user', text: userText });
  // do NOT post user back (webview already rendered it)

  const answer = await this.callOllama(userText);
  this.history.push({ role: 'assistant', text: answer });
  this.postAppend('assistant', answer);
}

  private postHistory() {
    if (!this._view) return;
    this._view.webview.postMessage({
      type: 'history',
      items: this.history
    });
  }

  private postAppend(role: 'user' | 'assistant', text: string) {
  if (!this._view) return;
  this._view.webview.postMessage({
    type: 'append',
    role,
    text
  });
}

  private async callOllama(userText: string): Promise<string> {
    try {
      const prompt = `You are Parham Copilot, a helpful coding assistant.\n\nUser: ${userText}\nAssistant:`;
      const response = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'deepseek-coder:6.7b',
          prompt,
          stream: false,
          options: {
            temperature: 0.2,
            top_p: 0.9,
            num_predict: 512
          }
        })
      });

      if (!response.ok) {
        return `Error from Ollama: ${response.status} ${response.statusText}`;
      }

      const data = await response.json();
      const raw = (data as any).response as string;
      return (raw ?? '').trim();
    } catch (err: any) {
      return `Error calling Ollama: ${err?.message ?? String(err)}`;
    }
  }
}