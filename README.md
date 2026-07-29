# Nexus MD Editor

**Theme-aware Markdown Editor/Viewer for VS Code featuring a Notion-style left sidebar, syntax-highlighted code blocks, drag-and-drop & paste attachments, and interactive knowledge graph with note backlinks & attachment nodes.**

*Created by **Ragubaran***

---

## 🚀 Overview

**Nexus MD Editor** turns Visual Studio Code into a powerful, Notion-style workspace for writing and managing Markdown documents. It seamlessly combines rich note editing, collapsible left sidebar navigation, automatic attachment handling, and real-time knowledge graph visualization.

---

## 📖 How to Use Nexus MD Editor

### 1. Opening Markdown Files

- **Default Custom Editor**: Open any `.md` or `.markdown` file in VS Code.
- **Reopen Existing File**: Right-click any open editor tab or press `Cmd+Shift+P` (macOS) / `Ctrl+Shift+P` (Windows/Linux) and select:
  > **Reopen With... > Nexus MD Editor**
- **Command Palette**: Run `Nexus MD Editor: Reopen with Nexus MD Editor` to convert the active editor.

---

### 2. Collapsible Notion-Style Left Sidebar

Click the **Sidebar Toggle** icon in the top left of the editor to show or hide the navigation panel:
- **Workspace Notes**: Quick search and navigate all `.md` notes in your workspace.
- **Table of Contents (TOC)**: Auto-generated heading hierarchy (`#`, `##`, `###`). Click any item to scroll directly to that section.
- **Backlinks to Note**: Automatically detects incoming wikilinks (`[[NoteName]]`) or Markdown links pointing to the active note.
- **File Attachments**: Lists all media, images, PDFs, and documents referenced in the current note.

---

### 3. Drag-and-Drop & Paste Attachments

- **Paste Images**: Copy an image to your clipboard and press `Cmd+V` / `Ctrl+V` anywhere in the editor area.
- **Drag & Drop Files**: Drag image/media files directly into the editor.
- **Automatic Asset Management**: Attached files are saved automatically into the `./assets` directory relative to your note and inserted cleanly into your document as Markdown links.

---

### 4. Interactive Knowledge & Attachment Graph

Visualize your entire markdown network with a force-directed physics graph:
- **Open Graph View**: Click the **🕸️ Graph View** tab in the top bar or run command:
  > `Nexus MD Editor: Open Knowledge & Attachment Graph`
- **Nodes**:
  - 🟠 **Current Note**: Highlighted active document.
  - 🔵 **Note Nodes**: Connected Markdown notes in workspace.
  - 🟢 **Attachment Nodes**: Linked media and files.
- **Click Node**: Click any note or attachment node in the graph to open the file directly in VS Code.

---

### 5. View Modes

Switch between standard editing modes using the top toolbar tabs:
- 📝 **Editor**: Clean, syntax-highlighted raw Markdown editor with real-time sync.
- 🌓 **Split**: Side-by-side live editor and rendered HTML preview.
- 👁️ **Preview**: Full-screen rendered document preview.
- 🕸️ **Graph View**: Workspace knowledge graph visualization.

---

### 6. Settings & Configuration

You can customize Nexus MD Editor via VS Code Settings (`Cmd+,` / `Ctrl+,`):

| Setting | Default | Description |
| :--- | :--- | :--- |
| `mdEditor.attachmentFolder` | `"assets"` | Subfolder name relative to the markdown file where dropped/pasted attachments are stored. |
| `mdEditor.wikiLinkFormat` | `"markdown"` | Format for inserted attachment links (`markdown` or `wikilink`). |

---

## 📄 License

Distributed under the **MIT License**. Created with ❤️ by **Ragubaran**.
