import * as vscode from 'vscode';


export class OllamaCompletionProvider implements vscode.InlineCompletionItemProvider {
  private debounceTimer?: NodeJS.Timeout;
  private cache: Map<string, string> = new Map();
  private lastCompletionTime = 0;

  // minimum interval between real API calls
  private readonly MIN_INTERVAL_MS = 1000;

  async provideInlineCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.InlineCompletionContext,
    token: vscode.CancellationToken
  ): Promise<vscode.InlineCompletionItem[] | null> {
    // Respect config: allow user to disable inline suggestions
    const config = vscode.workspace.getConfiguration('parhamsCopilot');
    const enabled = config.get<boolean>('enableInlineSuggestions', true);
    if (!enabled) return null;

    const debounceMs = config.get<number>('debounceMs', 400);

    // Allow automatic + explicit triggers
    if (context.triggerKind !== vscode.InlineCompletionTriggerKind.Automatic) {
  return null;
}

    // Don't spam the API
    const now = Date.now();
    if (now - this.lastCompletionTime < this.MIN_INTERVAL_MS) {
      return null;
    }

    // Use limited prefix/suffix around cursor (not whole file)
    const maxLines = 80;
    const startLine = Math.max(0, position.line - maxLines);
    const endLine = Math.min(document.lineCount - 1, position.line + maxLines);

    const prefixRange = new vscode.Range(
      new vscode.Position(startLine, 0),
      position
    );
    const suffixRange = new vscode.Range(
      position,
      document.lineAt(endLine).range.end
    );

    const textBeforeCursor = document.getText(prefixRange);
    const textAfterCursor = document.getText(suffixRange);

    // Cache key based on last chars + line
    const cacheKey = `${textBeforeCursor.slice(-100)}|${position.line}`;
    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey)!;
      return [new vscode.InlineCompletionItem(cached, new vscode.Range(position, position))];
    }

    // Debounce the actual completion request
    return new Promise((resolve) => {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
      }

      this.debounceTimer = setTimeout(async () => {
        if (token.isCancellationRequested) {
          resolve(null);
          return;
        }

        try {
          this.lastCompletionTime = Date.now();
          const completion = await this.getCompletion(
            document,
            textBeforeCursor,
            textAfterCursor
          );

          if (completion && completion.trim().length > 0) {
            this.cache.set(cacheKey, completion);

            // Simple LRU-like cleanup
            if (this.cache.size > 50) {
                const firstKey: string | undefined = this.cache.keys().next().value;
                if (firstKey) {
                  this.cache.delete(firstKey);
                }
            //   const firstKey = this.cache.keys().next().value;
            //   this.cache.delete(firstKey);
            }

            const item = new vscode.InlineCompletionItem(
              completion,
              new vscode.Range(position, position)
            );
            resolve([item]);
          } else {
            resolve(null);
          }
        } catch (error) {
          console.error('Completion error:', error);
          resolve(null);
        }
      }, debounceMs);
    });
  }

  private async getCompletion(
    document: vscode.TextDocument,
    prefix: string,
    _suffix: string
  ): Promise<string | null> {
    const config = vscode.workspace.getConfiguration('parhamsCopilot');
    const model = config.get<string>('model', 'deepseek-coder:6.7b');
    const temperature = config.get<number>('temperature', 0.2);

    // For now use simple continuation; FIM can be added per-model later
    const prompt = `
You are a code completion engine.
Continue the following code without explanations.

Language: ${document.languageId}

${prefix}
`;

    try {
      const response = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model,
          prompt: prompt,
          stream: false,
          options: {
            temperature: temperature,
            top_p: 0.95,
            stop: ['\n\n', '<|endoftext|>'],
            num_predict: 128
          }
        })
      });

      if (!response.ok) {
        console.error('Ollama response not ok:', response.status, response.statusText);
        return null;
      }

      const data = await response.json();
      let completion = (data as any).response as string;
      completion = this.cleanCompletion(completion, prefix);
      return completion;
    } catch (error) {
      console.error('Ollama API error:', error);
      return null;
    }
  }

  private cleanCompletion(completion: string, prefix: string): string {
    completion = completion.trim();

    const lastLine = prefix.split('\n').pop() || '';
    const trimmedLast = lastLine.trim();

    if (trimmedLast && completion.startsWith(trimmedLast)) {
      completion = completion.slice(trimmedLast.length);
    }

    const lines = completion.split('\n');
    if (lines.length > 5) {
      completion = lines.slice(0, 5).join('\n');
    }

    return completion;
  }

  public clearCache() {
    this.cache.clear();
  }
}