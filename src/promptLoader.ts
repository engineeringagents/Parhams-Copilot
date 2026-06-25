import * as vscode from 'vscode';
import * as path from 'path';

export async function loadPromptTemplate(
  context: vscode.ExtensionContext,
  relativePath: string
): Promise<string> {
  const uri = vscode.Uri.file(
    path.join(context.extensionPath, 'prompts', relativePath)
  );
  const raw = await vscode.workspace.fs.readFile(uri);
  return Buffer.from(raw).toString('utf8');
}

export async function buildPrompt(
  context: vscode.ExtensionContext,
  relativePath: string,
  vars: Record<string, string>
): Promise<string> {
  let template = await loadPromptTemplate(context, relativePath);

  for (const [key, value] of Object.entries(vars)) {
    const re = new RegExp(`{{${key}}}`, 'g');
    template = template.replace(re, value);
  }

  return template;
}