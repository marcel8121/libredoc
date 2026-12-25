import { pageNodeToDocxBuffer } from '@docmost/editor-ext';
import { markdownToHtml } from '@docmost/editor-ext';
import * as yauzl from 'yauzl';
import {
  htmlToJson,
  jsonToMarkdown,
  jsonToNode,
  jsonToText,
} from './collaboration.util';

const doc = {
  type: 'doc',
  content: [
    {
      type: 'details',
      content: [
        {
          type: 'detailsSummary',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Chapter' }],
        },
        {
          type: 'detailsContent',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
          ],
        },
      ],
    },
  ],
};

function documentXml(buffer: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      zip.on('entry', (entry) => {
        if (entry.fileName !== 'word/document.xml') return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return reject(streamError);
          const chunks: Buffer[] = [];
          stream.on('data', (chunk) => chunks.push(chunk));
          stream.on('end', () => resolve(Buffer.concat(chunks).toString()));
        });
      });
      zip.readEntry();
    });
  });
}

describe('toggle headings', () => {
  it('round-trips through Markdown', async () => {
    const json = htmlToJson(await markdownToHtml(jsonToMarkdown(doc)));

    expect(json.content[0].content[0]).toMatchObject({
      type: 'detailsSummary',
      attrs: { level: 2 },
      content: [{ type: 'text', text: 'Chapter' }],
    });
  });

  it('keeps the title in the plain text', () => {
    expect(jsonToText(doc)).toContain('Chapter');
  });

  it('exports the title to DOCX with a heading style', async () => {
    const buffer = await pageNodeToDocxBuffer(
      jsonToNode(doc) as any,
      async () => null,
    );

    expect(await documentXml(Buffer.from(buffer))).toContain(
      'w:val="Heading2"',
    );
  });
});
