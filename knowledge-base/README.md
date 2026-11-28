# Knowledge Base

This directory contains local knowledge documents that the BEMMS AI Copilot
can search and retrieve from. Documents are written in Markdown with YAML
frontmatter for metadata.

## Directory Structure

```
knowledge-base/
├── manufacturer-manuals/   — Equipment-specific maintenance guides
├── sops/                   — Standard operating procedures
├── troubleshooting/        — Common failure and troubleshooting guides
└── training/               — Biomedical engineering best practices
```

## Adding a New Document

1. Create a `.md` file in the appropriate category directory
2. Add YAML frontmatter with required metadata:

```yaml
---
title: "Document Title"
category: manufacturer-manual   # manufacturer-manual | sop | troubleshooting | training | regulatory | reference
equipment_types: [ventilator]   # optional: relevant equipment types
keywords: [keyword1, keyword2]  # search keywords
author: "Author Name"
last_updated: 2026-01-15
---
```

3. Write content using standard Markdown headings for sections
4. The copilot will automatically discover and index new documents

## How It Works

- Documents are parsed at runtime, split by heading sections
- Each section becomes a searchable chunk with its parent headings as context
- The AI uses `document.search` to find relevant sections by keyword/text match
- Citations reference the document title and section heading
- No database required — everything is file-based and Git-tracked

## Best Practices

- Use clear, descriptive headings (`##`, `###`) for section-level retrieval
- Include equipment model numbers and common terms in frontmatter keywords
- Keep sections focused — one topic per heading for better search precision
- Reference manufacturer documentation sources when applicable
