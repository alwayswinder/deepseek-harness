"""Generic UE editor MCP tool call: prints the tool's text result."""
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
        data_lines = [ln[5:].strip() for ln in body.splitlines() if ln.startswith('data:')]
        body = data_lines[-1] if data_lines else '{}'
    return json.loads(body), new_sid


def main():
    url, toolset, tool, args_json = sys.argv[1:5]
    args = json.loads(args_json or '{}')

    _, sid = rpc(url, None, {
        'jsonrpc': '2.0', 'id': 1, 'method': 'initialize',
        'params': {'protocolVersion': '2025-06-18', 'capabilities': {},
                   'clientInfo': {'name': 'dsh-ue-call', 'version': '1.0'}}})
    rpc(url, sid, {'jsonrpc': '2.0', 'method': 'notifications/initialized'})

    params = {'name': 'call_tool',
              'arguments': {'toolset_name': toolset, 'tool_name': tool, 'arguments': args}}
    res, _ = rpc(url, sid, {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call', 'params': params})
    if 'error' in res:
        print(json.dumps({'ok': False, 'error': res['error']}))
        return 1
    result = res['result']
    texts = [item['text'] for item in result.get('content', []) if item.get('type') == 'text']
    print(json.dumps({'ok': True, 'isError': result.get('isError', False), 'text': '\n'.join(texts)}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
