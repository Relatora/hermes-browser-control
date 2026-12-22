# Let Hermes use your browser

With the bridge, [Hermes Agent](https://github.com/NousResearch/hermes-agent) can work in your
Chrome from its terminal or app. You still approve sites and consequential actions in Chrome, even
if approvals are switched off in Hermes.

You need Node 20 or newer, and the extension from the same release as the bridge.

## 1. Add the bridge to Hermes

Put `hermes-browser-bridge.mjs` from the release somewhere it can stay. Then add it to `config.yaml`
in your Hermes folder (`hermes config path` prints where that is):

```yaml
mcp_servers:
  browser:
    command: node
    args: ["C:/tools/hermes-browser-bridge.mjs"]
    # Hermes gives up after 120 seconds by default. An approval in Chrome may take you longer.
    timeout: 400
```

Check it with:

```
hermes mcp test browser
```

It should list 12 tools. Restart Hermes, or start a new session, so that it picks them up.

## 2. Pair it with Chrome

The pairing code keeps other programs on your computer away from your browser. Show it with:

```
node C:/tools/hermes-browser-bridge.mjs code
```

In the side panel, open **Settings**, switch on **Let Hermes use this browser**, and paste the code.
The panel says "Connected to Hermes" while a Hermes process that uses the bridge is running.

## 3. Try it

> Use the browser tools to read the page I have open and tell me what it is about.

Chrome asks whether Hermes may use the site. If no side panel is open, the question comes in a small
window of its own. While Hermes is at work the side panel shows a strip with a **Stop** button.

## When it does not work

| What you see                                    | What to do                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| "Waiting for Hermes"                            | Hermes is not running, or its session started before you added the bridge. |
| "Hermes has a different pairing code"           | Show the code again and paste it. Codes differ per computer and user.      |
| "connected to another Chrome window or profile" | One Chrome profile at a time. Switch it off and on in the one you want.    |
| Hermes says Chrome is not connected             | Check the switch in Settings, and that Chrome is open.                     |
| Calls fail after two minutes                    | Add `timeout: 400` as above.                                               |

The bridge listens on port 8767, on your own computer only.

## Several Hermes processes

The Hermes gateway and a terminal each start their own bridge. The first one takes the port and the
others work through it. If the first one ends, another takes over.
