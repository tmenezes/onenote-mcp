import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('MCP stdio starts and surfaces authentication configuration errors', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('onenote-mcp.mjs')],
    env: { ...process.env, ONENOTE_AUTH_MODE: 'invalid' },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'auth-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.ok(tools.tools.some(tool => tool.name === 'listNotebooks'));
    const result = await client.callTool({ name: 'listNotebooks', arguments: {} });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Invalid ONENOTE_AUTH_MODE/);
    const page = await client.callTool({ name: 'getPage', arguments: {} });
    assert.equal(page.isError, true);
    assert.match(page.content[0].text, /Invalid ONENOTE_AUTH_MODE/);
    const save = await client.callTool({ name: 'saveAccessToken', arguments: {} });
    assert.equal(save.isError, true);
    assert.match(save.content[0].text, /cannot receive a token/);
  } finally {
    await client.close();
  }
});
