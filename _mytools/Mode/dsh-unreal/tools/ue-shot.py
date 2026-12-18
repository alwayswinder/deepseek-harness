"""Minimal MCP client for the UE editor: call a tool, save image content to a file."""
import base64
import json
import sys
import urllib.request


def rpc(url, sid, payload):
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'}
    if sid:
        headers['Mcp-Session-Id'] = sid
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method='POST')
    with urllib.request.urlopen(req, timeout=300) as resp:
        body = resp.read().decode('utf-8', 'replace')
        new_sid = resp.headers.get('Mcp-Session-Id')
    if not body.strip():
        return {}, new_sid
    if body.lstrip().startswith('event:') or body.lstrip().startswith('data:'):
        # SSE framing: take the last data line
        data_lines = [ln[5:].strip() for ln in body.splitlines() if ln.startswith('data:')]
        body = data_lines[-1] if data_lines else '{}'
    return json.loads(body), new_sid


def main():
    url, toolset, tool, args_json, out_png = sys.argv[1:6]
    toolset = '' if toolset == '-' else toolset
    tool = '' if tool == '-' else tool
    args = json.loads(args_json or '{}')

    res, sid = rpc(url, None, {
        'jsonrpc': '2.0', 'id': 1, 'method': 'initialize',
        'params': {'protocolVersion': '2025-06-18', 'capabilities': {},
                   'clientInfo': {'name': 'dsh-frame-grab', 'version': '1.0'}}})
    rpc(url, sid, {'jsonrpc': '2.0', 'method': 'notifications/initialized'})

    call_args = {'arguments': args}
    if toolset:
        call_args['toolset_name'] = toolset
    if tool:
        call_args['tool_name'] = tool
    res, _ = rpc(url, sid, {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call',
                            'params': {'name': 'call_tool' if toolset else 'CaptureEditorImage',
                                       'arguments': call_args}})

    if 'error' in res:
        print(json.dumps({'ok': False, 'error': res['error']}))
        return 1
    result = res['result']
    saved = []
    texts = []
    for item in result.get('content', []):
        if item.get('type') == 'image':
            data = base64.b64decode(item['data'])
            path = out_png if len(result['content']) == 1 else out_png.replace('.png', f'_{len(saved)}.png')
            with open(path, 'wb') as f:
                f.write(data)
            saved.append(path)
        elif item.get('type') == 'text':
            texts.append(item['text'])
    # Some toolset calls return the image as base64 inside a JSON text payload.
    for text in texts:
        try:
            payload = json.loads(text)
        except ValueError:
            continue
        node = payload.get('returnValue', payload) if isinstance(payload, dict) else None
        if isinstance(node, dict) and isinstance(node.get('data'), str):
            blob = node['data']
        elif isinstance(node, dict) and isinstance(node.get('image'), dict) and isinstance(node['image'].get('data'), str):
            blob = node['image']['data']
        else:
            continue
        with open(out_png, 'wb') as f:
            f.write(base64.b64decode(blob))
        saved.append(out_png)
        break
    print(json.dumps({'ok': True, 'isError': result.get('isError', False),
                      'images': saved, 'text': '\n'.join(texts)[:600]}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
