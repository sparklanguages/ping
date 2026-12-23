# Which AI apps can connect to a remote MCP server Ping hosts

Research for [#264](https://github.com/sparklanguages/ping/issues/264), part of [#263](https://github.com/sparklanguages/ping/issues/263). Checked on 2026-12-23 against vendor documentation only. Nothing was tested in a live account. These pages change often, so check them again before building.

In this file, a **custom server** is one added by its URL, without a directory listing. Google also uses the name "Connected Apps" for its own directory programme. That is not Ping's **Connected app**.

## Short answer

- **Claude works.** Every plan can use a custom server, and once connected it works in the phone apps. On Team and Enterprise an Owner adds it first. No review is needed.
- **Gemini works for a company, through an admin.** The business version of Gemini (team plans and Gemini Enterprise) accepts a custom server that an admin adds once. Each person then signs in as themselves, and it works in the Gemini Business phone app.
- **A team plan is included in eligible Google Workspace Business Starter, Standard and Plus subscriptions** at no extra cost. Existing customers need an admin to turn it on, and the rollout runs into January 2027.
- **Personal Gemini accounts are blocked in the EU for now.** Custom servers in the normal Gemini app need a personal account, an adult and the US. Work accounts can't use them there at all.
- **ChatGPT works on Business, Enterprise and Edu, on the web.** **Free and Go can't add one**, and OpenAI's pages disagree about Plus and Pro. Use on a phone after connecting isn't documented.
- **One server can serve all three:** Streamable HTTP over public HTTPS, OAuth authorization code with PKCE (S256), refresh tokens, and `readOnlyHint: true` on every tool.
- **Client registration is where they differ.** Claude and ChatGPT can identify themselves automatically. Business Gemini can't: it needs a client ID **and secret** that Ping issues beforehand.

## Comparison

| | Claude | Gemini app, personal account | Gemini app, work account | Gemini team plan | Gemini Enterprise (new version) | ChatGPT |
| - | - | - | - | - | - | - |
| Custom server allowed | Yes, all plans. Free: one | Yes, with limits | No | Yes | Yes | Business, Enterprise, Edu. **Free and Go: no.** Plus and Pro: sources conflict |
| Works in Spain | Yes | **No**, US only | No | Probably: no EU exclusion found, but Spain isn't named | Probably, same reason | Yes |
| Who adds it | The person, or an Owner on Team and Enterprise | The person, on the web | n/a | An admin | An admin | Business: admin or owner. Enterprise and Edu: also members given permission |
| Phone use once connected | Yes | Yes | n/a | Yes, Gemini Business app | Yes | **Unknown** |
| Transport | Streamable HTTP; old SSE still accepted | Streamable HTTP is the safe choice | n/a | Streamable HTTP only | Streamable HTTP only | Streamable HTTP or SSE |
| Client registration | CIMD, DCR or preregistered | DCR or preregistered | n/a | Preregistered, **secret required** | Preregistered, **secret required** | CIMD, DCR or preregistered |
| Required tool names | None | None found | n/a | None found | None found | None |
| Listing or review needed | No | No | n/a | No | No | No |

CIMD is a Client ID Metadata Document: the app's client ID is a URL that describes it. DCR is Dynamic Client Registration: the app registers itself with Ping's sign-in server.

## Claude

**Plans and setup**

- Custom connectors are available on Free, Pro, Max, Ultra, Team and Enterprise, with one connector on Free. [[Claude help](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)]
- On Team, only Owners can add one. On Enterprise, a custom role can also allow it. Each member then connects with their own account. [[Claude help](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)]
- Spain is a supported country. [[Anthropic](https://www.anthropic.com/legal/supported-regions)]
- Ping can offer an install link that fills in the name and URL. The person still confirms it. [[Claude docs](https://claude.com/docs/connectors/building/directory-vs-custom)]

**Phone**

- A service connected on the web or desktop is available in the iOS and Android apps. Adding connectors on a phone is in beta, and web and desktop are the main route for custom ones. [[Claude help](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities)]

**Connection and sign-in** [[Claude auth docs](https://claude.com/docs/connectors/building/authentication)]

- Requests come from Anthropic's servers, not the person's device. The server must be public, on port 443. [[Claude help](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)]
- Callback for web, desktop, mobile and Cowork: `https://claude.ai/api/mcp/auth_callback`. Claude Code uses a loopback address on a changing port.
- An unauthenticated request must get a `401`. Protected resource metadata must name the server's exact URL.
- Claude uses CIMD when the metadata advertises `client_id_metadata_document_supported: true` and `none` as a token endpoint method. Otherwise it normally falls back to DCR.
- PKCE S256 is always used. Discovery, registration and token endpoints have 10 seconds to answer, and refreshes 30.
- Refresh tokens should be rotated for public clients.

**Tools**

- Results are limited to about 150,000 characters, and a call to 240 seconds. [[Claude docs](https://claude.com/docs/connectors/building)]
- `readOnlyHint: true` can let a tool run without asking each time, depending on settings. For a listing, every tool needs a title and the right hint, and a name of at most 64 characters. [[Claude review criteria](https://claude.com/docs/connectors/building/review-criteria)]

**Directory**

- Listing is optional. It adds discovery, not access: both kinds use the same transport and sign-in. [[Claude docs](https://claude.com/docs/connectors/building/directory-vs-custom)]

## Gemini

Google has several products with similar names, and their rules differ.

### Normal Gemini app (gemini.google.com)

**Custom servers** [[Gemini help](https://support.google.com/gemini/answer/17209137?hl=en)]

- The person must be 18 or over, in the US, and signed in with a personal Google Account. Work and school accounts are excluded "for now".
- History must be on, and the feature is in English only.
- The server is added on the web. It then works in the web and mobile apps.
- If the server has no DCR, the person can type in client credentials.

**Sign-in**

- The callbacks are under `https://oauth-redirect.googleusercontent.com/`, with sandbox and test variants. [[Google OAuth guide](https://developers.google.com/connected-apps/mcp/oauth)]
- That guide says a `registration_endpoint` is required even if the server supports CIMD. Google's newer publishing guide says it tries CIMD first, then DCR. [[Publishing guide](https://developers.google.com/connected-apps/gpc/perform-the-steps)] Offering DCR as well covers both.
- Google advises **not** rotating refresh tokens. [[Google OAuth guide](https://developers.google.com/connected-apps/mcp/oauth)] This is the opposite of Claude's advice.

**Publishing to Google's directory**

- Google's Connected Apps Platform is a preview that developers apply to join. [[Google](https://developers.google.com/connected-apps)]
- The developer picks countries and languages, and Google reviews the app before release. Testers need `@gmail.com` accounts. [[Publishing guide](https://developers.google.com/connected-apps/gpc/perform-the-steps)]
- **Unknown:** whether a published app would reach personal accounts in Spain, or any work account, and whether Google would accept an internal staff tool.

### Team plan ("Gemini for business", enterprise.gemini.google.com)

**Which Workspace editions include it**

| Edition | Team plan included |
| - | - |
| Business Starter, Standard, Plus | Yes, if eligible |
| Enterprise | No |
| Essentials, Frontline, Education, Nonprofits | No |

Source: [Gemini Admin console](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-the-gemini-admin-console).

- It costs nothing extra on eligible Business editions and needs no separate licences. Other organisations may be able to buy Team Standard or Team Premium, for up to 200 users. [[About Gemini for business](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-gemini-for-business)]
- Google says subscriptions managed by a reseller aren't eligible for automatic setup as a new customer. Whether that also blocks an existing customer from opting in isn't clear. [[About Gemini for business](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-gemini-for-business)]
- An organisation with Gemini Enterprise Standard, Plus or Pay-as-you-go can't have a team plan too. It uses the Enterprise route below. [[Gemini Admin console](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-the-gemini-admin-console)]
- For existing customers, opt-in began on 16 December 2026 and expands through January 2027. If the admin sees neither the opt-in nor "Manage service", the rollout hasn't arrived or the domain isn't eligible. [[Workspace Updates](https://workspaceupdates.googleblog.com/2026/12/bringing-gemini-agent-and-new-admin-controls-to-Google-Workspace-Business-plans.html)]

**Custom servers are covered.** Google says the route applies to both Workspace-included and standalone team plans. [[Workspace help](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/set-up-agent-gateway-for-workspace-mcp-ingress)]

**EU**

- No page found excludes the EU, and Workspace is available in most countries. But Google also says these plans are offered in "select regions" without listing them, so Spain is likely but unconfirmed. [[Gemini Admin console](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-the-gemini-admin-console)], [[Workspace countries](https://knowledge.workspace.google.com/admin/support/troubleshooting/countries-or-regions-where-google-workspace-is-available)]
- Data is processed globally. There is no regional processing or data residency. [[Security and data](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/security-and-data)] Workspace Data Regions, Vault, and ISO and SOC certifications don't cover the team plan. [[Gemini Admin console](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-the-gemini-admin-console)]

**Admin steps**

1. A **super admin** allows Gemini for business in `admin.google.com`, under AI and agents > Settings. This turns it on for everyone, and can then be narrowed by unit or group. [[About Gemini for business](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-gemini-for-business)]
2. An admin opens `gemini.admin.google.com`, then Library > Connectors > Add MCP Server. [[Custom MCP server](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server)]
3. The admin enters the server URL, client ID, client secret, authorization URL and token URL, then signs in to verify them. [[Custom MCP server](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server)]
4. The admin can set each tool to Allow, Allow if safe, Ask or Block, for everyone or by group. [[Manage connectors](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/manage-connectors)]
5. Each person connects with their own account for that service. [[User guide](https://docs.cloud.google.com/gemini-enterprise/client/team/web/customize-connectors)]

**Which role adds the server:** a super admin can do every task. Google otherwise says only "administrator account", and its table of privileges has no row for connectors. The prebuilt Services Admin role includes "Manage Gemini Enterprise", but no page confirms that this is enough. [[Administrator roles](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/assign-licenses)]

**What the server must do** [[Custom MCP server](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server)]

- Use Streamable HTTP on a public HTTPS address. SSE isn't supported.
- Accept the callback `https://vertexaisearch.cloud.google.com/oauth-redirect`.
- Issue a confidential client. Clients without a secret aren't supported. PKCE is an optional checkbox.
- Return a refresh token, or verification fails.
- Use an authorization URL with no query string.

**Phone**

- The mobile app supports the same connectors as the web, and a person can connect one there. [[Mobile connectors](https://docs.cloud.google.com/gemini-enterprise/client/team/mobile/customize-connectors)]
- This is the separate **Google Gemini Business** app. The admin must allow mobile access, and the person joins with a QR code or link. [[Get started](https://knowledge.workspace.google.com/ai/get-started-with-gemini-in-google-workspace)]

**Unknown:** whether team plans use `readOnlyHint` to skip approval. The documented control is the admin's setting for each tool.

### Gemini Enterprise

- **New version** (Enterprise, Enterprise Plus, Pay-as-you-go): the same admin route, callback, transport and secret rules as the team plan. [[Enterprise custom MCP server](https://docs.cloud.google.com/gemini-enterprise/client/enterprise/admin/custom-mcp-server)] It currently runs only in Google's global location, without data residency. [[Locations](https://docs.cloud.google.com/gemini-enterprise/client/enterprise/locations)] Its mobile app supports the same connectors as the web. [[Enterprise mobile](https://docs.cloud.google.com/gemini-enterprise/client/enterprise/mobile/customize-connectors)]
- **Classic version** (Standard, Plus): set up in Google Cloud, with an EU multi-region option. Google advises at most 100 enabled actions. Actions are off until enabled, and every call asks for confirmation unless the tool has `readOnlyHint`. The server needs an IPv4 address and a full certificate chain. [[Classic custom MCP server](https://docs.cloud.google.com/gemini/enterprise/docs/connectors/custom-mcp-server/set-up-custom-mcp-server)]
- **Classic Business edition:** a team admin adds the server, with the same callback and a client secret. Google labels it pre-release. [[Business edition help](https://support.google.com/g/answer/17106276?hl=en)]

### Workspace Marketplace connectors and Workspace Studio

This is a different route from the team plan. **No documented way was found to add a custom or privately listed MCP server here.**

- The Marketplace has a catalogue of third-party connectors for Gemini in Workspace and for Studio. Admins control it with the Marketplace allowlist. [[Workspace integrations](https://knowledge.workspace.google.com/admin/generative-ai/support-access-to-workspace-integrations)]
- That admin page lists Business Standard and Plus, and Enterprise Standard and Plus, along with some add-ons. A user help page also lists Enterprise Essentials editions. [[Connectors in Workspace](https://support.google.com/docs/answer/16796422?hl=en)] Business Starter is on neither list.
- Marketplace apps can be public, with a Google review, or private to one organisation, with no review. [[Publishing](https://developers.google.com/workspace/marketplace/how-to-publish)] The app types Google documents are web apps, Drive apps, add-ons and Chat apps. MCP connectors aren't among them. [[App integrations](https://developers.google.com/workspace/marketplace/list-multiple-app-integrations)]
- **Unknown:** how a company gets into the connector catalogue. No official process was found.
- Studio does accept custom steps built as Workspace add-ons. [[Extend Studio](https://developers.google.com/workspace/add-ons/studio)] Those are steps in an automated flow, not a way for someone to ask Gemini about Ping.

### How a person without admin rights can check

- Sign in at [enterprise.gemini.google.com](https://enterprise.gemini.google.com). The header names the Gemini plan. Google says a 404 there means no active Team licence. [[Sign-up guide](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/sign-up)]
- If the plan is active, Customize > Connectors shows what the admin has made available. [[User guide](https://docs.cloud.google.com/gemini-enterprise/client/team/web/customize-connectors)]
- Neither check reveals the Workspace edition. That is in the Admin console under Billing > Subscriptions, which needs the Billing Management privilege. [[Which edition](https://knowledge.workspace.google.com/admin/billing/which-edition-and-payment-plan-do-i-have)] No official way for other users to see it was found, so they need to ask an admin.
- Seeing Marketplace connectors doesn't prove there is a team plan, because the two cover different editions.

## ChatGPT

**Plans**

- OpenAI's help article says custom servers are for Business, Enterprise and Edu, on ChatGPT web. On Business, only admins and owners can add and publish one. On Enterprise and Edu, admins can let chosen members add one, but only admins and owners publish. [[OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)]
- **Free and Go: no.** The help article doesn't include them, and the pricing page doesn't tick "Developer mode (beta)" for them. [[Pricing](https://chatgpt.com/pricing/)] For someone who doesn't pay for an AI app, Claude Free is the personal option that works in Spain, with one custom connector.
- **Conflict:** the pricing page ticks "Developer mode (beta)" for Plus and Pro, and not for Free and Go. [[Pricing](https://chatgpt.com/pricing/)] The developer guide describes adding a server as a personal plugin and names no plan. [[Custom MCP guide](https://developers.openai.com/api/docs/guides/custom-mcp-server)] Test with a real Plus account before promising it.
- The help article says there are no geographic restrictions. [[OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)] Spain is a supported country. [[Supported countries](https://help.openai.com/en/articles/7947663-chatgpt-and-openai-api-supported-countries-and-territories)]

**Phone**

- Connecting a custom server is web only. [[OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)]
- **Unknown:** whether it then works in the phone app. Plugins in general exist on mobile, but some features are limited to certain devices. [[Plugins](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)]

**Connection and sign-in** [[OpenAI auth docs](https://developers.openai.com/plugins/build/auth)]

- Streamable HTTP and SSE both work. [[Custom MCP guide](https://developers.openai.com/api/docs/guides/custom-mcp-server)]
- CIMD is preferred. DCR and preregistered clients also work.
- PKCE S256 must be advertised. The `resource` value must be carried through sign-in and into the token.
- The callback is `https://chatgpt.com/connector/oauth/{callback_id}`, different for each connection. It becomes the fixed `https://chatgpt.com/connector_platform_oauth_redirect` if the sign-in server supports issuer identification (RFC 9207).
- Without refresh tokens, people may have to sign in again. [[OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)]

**Tools**

- `search` and `fetch` tools are no longer required for custom servers. Company knowledge still uses only servers that have them. [[OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)]
- A tool without `readOnlyHint` is treated as a write action. [[Custom MCP guide](https://developers.openai.com/api/docs/guides/custom-mcp-server)]
- On a workspace, the tool list may be a fixed snapshot that an admin must refresh after changes. [[OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)]

**Directory**

- Public listing needs identity verification and a review. OpenAI tells people with a private or workspace-only server to use a custom connection instead. A project with EU data residency can't currently submit a server for review. [[Review requirements](https://developers.openai.com/plugins/deploy/app-review)]

## What this means for Ping's server

These are conclusions from the sources above, not vendor statements.

1. Use Streamable HTTP on one public HTTPS address, on port 443 and reachable over IPv4.
2. Support three kinds of client: CIMD, DCR, and a preregistered confidential client. Business Gemini needs the third.
3. Require PKCE S256. Business Gemini sends it only if its admin ticks the PKCE box, so the setup guide must say so.
4. Issue refresh tokens, and make rotation a setting for each client. Claude and Google give opposite advice.
5. Allow exact callbacks for each app. ChatGPT's fixed callback depends on RFC 9207.
6. Mark every tool `readOnlyHint: true`, with a title, a short name and small results.
7. No listing is needed for Claude, business Gemini or ChatGPT workspaces.

## Unknowns

| Question | How to settle it |
| - | - |
| Is the Gemini team plan offered in Spain? | An admin looks for the opt-in in the Admin console |
| Does a reseller-managed Workspace subscription get it? | Ask the reseller or Google |
| What is the lowest admin role that can add a server? | Try the Services Admin role, or use a super admin |
| Do team plans act on `readOnlyHint`? | Test on a team plan |
| Would a listing with Google reach personal accounts in Spain, or accept a staff tool? | Ask Google through the preview form |
| Can ChatGPT Plus or Pro add a custom server today? | Test on a real account |
| Could ChatGPT Free use Ping through a public directory listing, and would OpenAI accept a staff tool? | Check OpenAI's plugin rules, or ask OpenAI |
| Does a custom server work in ChatGPT's phone app? | Test on a real account |
| How does a company join the Workspace connector catalogue? | Ask Google |
