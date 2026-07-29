import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

export interface GraphNode {
  id: string;
  label: string;
  type: 'note' | 'attachment';
  path: string;
  extension?: string;
  isCurrent?: boolean;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: 'backlink' | 'attachment';
}

export interface WorkspaceGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export class BacklinkIndexer {
  public static async scanWorkspace(currentUri?: vscode.Uri): Promise<WorkspaceGraphData> {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const nodeMap = new Map<string, GraphNode>();

    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
      if (currentUri) {
        const currentPath = currentUri.fsPath;
        const filename = path.basename(currentPath);
        const currentNode: GraphNode = {
          id: currentPath,
          label: filename,
          type: 'note',
          path: currentPath,
          isCurrent: true
        };
        nodes.push(currentNode);
        // Parse current document for attachments and links
        try {
          const content = fs.readFileSync(currentPath, 'utf8');
          this.parseDocument(currentPath, content, nodeMap, nodes, edges);
        } catch (e) {
          // File might be untitled/new
        }
      }
      return { nodes, edges };
    }

    const mdFiles = await vscode.workspace.findFiles('**/*.md', '**/node_modules/**');
    
    // First pass: add all markdown notes as nodes
    for (const file of mdFiles) {
      const filePath = file.fsPath;
      const label = path.basename(filePath, '.md');
      const isCurrent = currentUri ? currentUri.fsPath === filePath : false;

      const node: GraphNode = {
        id: filePath,
        label,
        type: 'note',
        path: filePath,
        isCurrent
      };
      nodeMap.set(filePath, node);
      nodeMap.set(label.toLowerCase(), node);
      nodes.push(node);
    }

    // Second pass: read files, find backlinks and attachments
    for (const file of mdFiles) {
      const filePath = file.fsPath;
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        this.parseDocument(filePath, content, nodeMap, nodes, edges);
      } catch (e) {
        console.error(`Failed to read file ${filePath}:`, e);
      }
    }

    return { nodes, edges };
  }

  private static parseDocument(
    sourcePath: string,
    content: string,
    nodeMap: Map<string, GraphNode>,
    nodes: GraphNode[],
    edges: GraphEdge[]
  ) {
    const dir = path.dirname(sourcePath);

    // Match Wikilinks [[TargetNote]] or [[TargetNote|Alias]] or ![[Attachment]]
    const wikiLinkRegex = /(!)?\[\[(.*?)\]\]/g;
    let match: RegExpExecArray | null;

    while ((match = wikiLinkRegex.exec(content)) !== null) {
      const isEmbed = !!match[1];
      const rawTarget = match[2].split('|')[0].trim();
      if (!rawTarget) continue;

      const ext = path.extname(rawTarget).toLowerCase();
      const isAsset = isEmbed || ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.pdf', '.mp4', '.mp3'].includes(ext);

      if (isAsset) {
        const assetPath = path.isAbsolute(rawTarget) ? rawTarget : path.resolve(dir, rawTarget);
        let assetNode = nodes.find(n => n.id === assetPath);
        if (!assetNode) {
          assetNode = {
            id: assetPath,
            label: path.basename(rawTarget),
            type: 'attachment',
            path: assetPath,
            extension: ext
          };
          nodes.push(assetNode);
        }
        edges.push({
          source: sourcePath,
          target: assetNode.id,
          type: 'attachment'
        });
      } else {
        // Note wikilink
        const targetLower = rawTarget.toLowerCase();
        const targetNode = nodeMap.get(targetLower);
        if (targetNode) {
          edges.push({
            source: sourcePath,
            target: targetNode.id,
            type: 'backlink'
          });
        }
      }
    }

    // Match Markdown links [Text](url) or ![Alt](url)
    const mdLinkRegex = /(!)?\[([^\]]*)\]\(([^)]+)\)/g;
    while ((match = mdLinkRegex.exec(content)) !== null) {
      const isImage = !!match[1];
      const targetUrl = match[3].trim();
      if (!targetUrl || targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) continue;

      const resolvedPath = path.isAbsolute(targetUrl) ? targetUrl : path.resolve(dir, targetUrl);
      const ext = path.extname(targetUrl).toLowerCase();

      if (isImage || ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.pdf', '.mp4'].includes(ext)) {
        let assetNode = nodes.find(n => n.id === resolvedPath);
        if (!assetNode) {
          assetNode = {
            id: resolvedPath,
            label: path.basename(targetUrl),
            type: 'attachment',
            path: resolvedPath,
            extension: ext
          };
          nodes.push(assetNode);
        }
        edges.push({
          source: sourcePath,
          target: assetNode.id,
          type: 'attachment'
        });
      } else if (ext === '.md' || ext === '') {
        const targetNode = nodes.find(n => n.id === resolvedPath || n.id === resolvedPath + '.md');
        if (targetNode) {
          edges.push({
            source: sourcePath,
            target: targetNode.id,
            type: 'backlink'
          });
        }
      }
    }
  }
}
