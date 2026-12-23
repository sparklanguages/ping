# What happens to Ping data in each AI app

Research for [#265](https://github.com/sparklanguages/ping/issues/265). Sources checked on 2026-12-23.

**This is not legal advice.** It reports what vendors, regulators and the law say. It makes no finding about Spark's own position. Lines marked **Inference** are our reading, not something a source states. AI product terms change often, so check again before launch.

## Short answer

- **Company accounts:** Claude Team and Enterprise, ChatGPT Business and Enterprise, and Google's Gemini products for organisations all promise not to train on customer data by default. A data processing agreement comes with each. For the Google plans outside core Workspace, that is partly our reading of the terms.
- **Personal accounts:** we found no agreement in which the vendor acts as the employer's processor. The vendor's privacy policy makes the vendor the controller. The user's own settings, not the employer's, decide whether Gemini and ChatGPT may train on content from connected apps.
- **Claude's personal terms for the EEA rule out work use.** The user agrees not to use the service "for any commercial or business purposes" ([Consumer Terms](https://www.anthropic.com/legal/consumer-terms), effective 2025-10-08).
- **The AEPD tells staff to use only authorised AI tools and connections.** Its October 2026 guide for users also says not to connect work email or documents to a personal AI account, and names student data among the data the organisation stays responsible for ([AEPD guide, p. 11](https://www.aepd.es/guias/decalogo-usuarios-asistentes-agentes-ia.pdf)). It is guidance, not a binding rule, and it doesn't discuss an employer that approves such a link.
- **Personal Gemini can't connect to Ping from Spain today.** Custom MCP apps need a personal Google Account and a user aged 18 or over in the US ([Google help](https://support.google.com/gemini/answer/17209137?hl=en)).
- **For Gemini, the product decides almost everything.** We confirmed custom MCP servers on the Team plan and the new Enterprise plans, which are global only, and on Enterprise (Classic), which has an EU option. Gemini in Workspace offers EU data regions on some editions, but we couldn't confirm that it accepts a custom MCP server.
- **EU residency is limited elsewhere too.** ChatGPT Enterprise offers it to eligible new customers. We found no EU storage option for Claude Team or Enterprise.

## Product names

Google uses "Gemini for business" in two ways. Its [Cloud terms](https://cloud.google.com/terms/service-terms) (section 33) use it as the new name for all of Gemini Enterprise. Elsewhere it often means the Team plans. This file uses:

- **Gemini in Workspace:** the Gemini app on a work account, and Gemini inside Gmail, Docs and similar.
- **Team plan:** a "Team plan in Gemini for business". One version is included with eligible Business Starter, Standard and Plus editions of Workspace, and one is sold alone.
- **Enterprise (new):** the Enterprise, Enterprise Plus and Pay-as-you-go plans.
- **Enterprise (Classic):** the older Gemini Enterprise Standard and Plus editions.

## Comparison

"DPA" is a data processing agreement. Links and dates are in the details below.

### Personal accounts

| | Claude Free, Pro, Max, Ultra | Gemini app | ChatGPT Free, Go, Plus, Pro |
|---|---|---|---|
| **Training on connected content** | Help page: raw connector content is excluded, but text copied into the chat is not. The privacy policy is broader | Yes, if the training setting is on | Yes, if "Improve the model for everyone" is on |
| **Who controls it** | The user | The user | The user |
| **Retention** | Until deleted, then up to 30 days. Up to 5 years de-identified if training is allowed | 18 months by default (3, 36 or no limit). Reviewed chats: up to 3 years | Until deleted, then up to 30 days, with exceptions |
| **Human review** | Not by default. Possible for feedback and policy enforcement | Yes, even with training off | Yes, for listed reasons, including model improvement unless opted out |
| **Location** | US and other countries | Servers around the world | US and other countries |
| **EU residency** | None found | None found | None found |
| **DPA with the employer** | None found | None found | None found |
| **Can connect to Ping?** | Yes, by its help page | No: US only | Unclear |

### Company accounts: Claude and ChatGPT

| | Claude Team, Enterprise | ChatGPT Business | ChatGPT Enterprise, Edu |
|---|---|---|---|
| **Training on connected content** | No, by default. Feedback is an exception | No, by default | No, by default |
| **Who controls it** | The organisation. Owners can turn feedback off | The organisation, by opting in | The organisation, by separate agreement |
| **Retention** | Until deleted, then up to 30 days. Enterprise can set a period | Admins control it. Deleted chats: up to 30 days | Admins control it. Deleted chats: up to 30 days |
| **Human review** | Safety review, support and incidents. No fuller limits found | Authorised staff, and contractors checking for abuse | Authorised staff, for incidents, recovery with permission, or legal need |
| **Location** | Stored in the US. Processed in several regions | Storage region can be chosen for new workspaces | Storage region can be chosen for new, eligible workspaces |
| **EU residency** | None found | Partial: storage only, and a copy goes to the US | Storage, plus model processing if eligible |
| **DPA** | Customer and Anthropic Ireland | Customer and OpenAI Ireland | Customer and OpenAI Ireland |

### Company accounts: Google

| | Gemini in Workspace | Team plan | Enterprise (new) | Enterprise (Classic) |
|---|---|---|---|---|
| **Training on customer data** | No, without permission | No, without permission | No, without permission | No, without permission |
| **Retention** | Gemini app: 3, 18 or 36 months, default 18. If history is off: up to 72 hours | With Workspace: until the user deletes. Sold alone: 60 days. Some models: up to 30 days of logging | Period not found. Some models: up to 30 days of logging | Period not found |
| **Human review** | No, without permission. See the third-party caveat | Not stated | Not stated | Not stated |
| **EU residency** | Yes, on eligible editions | No, global only | No, global only | Yes, `eu` multi-region |
| **DPA** | Cloud Data Processing Addendum (CDPA) | Yes. CDPA (**Inference**, sources conflict) | CDPA (**Inference**) | CDPA (**Inference**) |
| **Custom MCP server** | Unclear. Named partners confirmed | Yes, added by an admin | Yes, added by an admin | Yes, but blocked until an admin allows it |

## Details: Claude

### Personal

- **Contract:** [Consumer Terms](https://www.anthropic.com/legal/consumer-terms), effective 2025-10-08, with Anthropic Ireland. They cover people acting wholly or mainly outside their trade or profession, and bar commercial or business use.
- **Controller:** Anthropic Ireland, for people in the EEA ([Privacy Policy](https://www.anthropic.com/legal/privacy), effective 2026-12-10).
- **Training:** two Anthropic sources differ.
  - The [help page](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) (2026-03-16) says training data excludes raw connector content, including from remote MCP servers. Data copied into the conversation may be included.
  - The newer Privacy Policy says content retrieved from connected services becomes part of the user's Inputs, and that Inputs may be used for training unless the user opts out. It mentions no connector exception.
- **Exceptions to opting out:** conversations flagged for safety review, and feedback the user sends. The help page says feedback also excludes raw connector content. Incognito chats aren't used to improve Claude.
- **Retention** ([help page](https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data), 2026-07-01):
  - deleted chats: removed from back-end systems within 30 days;
  - chats used for training: up to 5 years, de-identified;
  - flagged chats: up to 2 years, and safety scores up to 7 years;
  - feedback: 5 years.
- **Human review:** staff can't see conversations by default. The exceptions are feedback and policy enforcement ([help page](https://privacy.claude.com/en/articles/10458704-how-does-anthropic-protect-the-personal-data-of-claude-users), 2026-03-16).
- **Location:** data goes to the US or other countries outside the EEA. Anthropic relies on adequacy decisions, standard contractual clauses and, in some cases, legal exceptions (Privacy Policy, section 5).

### Team and Enterprise

- **Contract:** [Commercial Terms](https://www.anthropic.com/legal/commercial-terms), effective 2025-06-17, with Anthropic Ireland for EEA customers. They say Anthropic may not train on Customer Content.
- **Feedback exception:** the [commercial help page](https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training) (2026-08-18) says chats sent as feedback may be used for training, without raw connector content. Owners can turn feedback off.
- **DPA:** the [DPA](https://www.anthropic.com/legal/data-processing-addendum), effective 2025-02-24, is part of the Commercial Terms. The customer is controller and Anthropic is processor. It includes standard contractual clauses. It lists special categories of data as "None".
- **Retention:** chats stay until deleted, then go within 30 days. Flagged chats and feedback follow the same longer periods as personal accounts ([help page](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), 2026-07-01). Enterprise can [set its own period](https://privacy.claude.com/en/articles/10440198-configure-custom-data-retention-controls-for-enterprise-plans).
- **Location:** data is stored in the US. By default, traffic may be processed in the US, Europe, Asia and Australia ([help page](https://privacy.claude.com/en/articles/7996890-where-are-your-servers-located-do-you-host-your-models-on-eu-servers), 2026-06-15).
- **Human review:** the same help page mentions internal safety review, support and incident response. We found no page that sets out for Team and Enterprise who may read chats, as there is for personal accounts.
- **EU residency:** the self-serve location setting for Enterprise is [US-only](https://claude.com/changelog/us-only-inference-enterprise). Anthropic's [regional compliance page](https://claude.com/regional-compliance) offers Europe through AWS Bedrock, Google Vertex and Microsoft Foundry, not the Claude apps.
- **Connecting:** an Owner must add a custom connector before members can use it ([help page](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)).

## Details: Gemini

### Personal Gemini app

- **Contract and controller:** Google Ireland provides the app in the EEA, and is the controller for users there under the [Google Privacy Policy](https://policies.google.com/privacy?gl=ES&hl=en) ([Gemini Apps Privacy Hub](https://support.google.com/gemini/answer/13594961?hl=en), notice dated 2026-11-16, page updated 2026-12-14). Under the [Google Terms](https://policies.google.com/terms?gl=ES&hl=en) (effective 2026-07-30), using a service on behalf of an organisation needs agreement from its authorised representative.
- **Training:** if the chat content setting in Gemini History is on, Google trains on chats, including "Data from apps you connect to Gemini". If it is off, future chats aren't used to train generative models unless the user sends feedback.
- **Human review:** reviewers see a subset of chats. With training off, chats are still reviewed to improve services in other ways and for safety. Google tells users not to enter confidential information they wouldn't want a reviewer to see.
- **Retention:** 18 months by default. Reviewed chats are kept for up to 3 years, even if the user deletes them. With History off, chats are kept for around 2 months.
- **History is required:** custom apps don't work with History off ([help page](https://support.google.com/gemini/answer/17209137?hl=en)).
- **Location:** Google runs servers around the world. It relies on adequacy decisions, the EU-US Data Privacy Framework and standard contractual clauses ([frameworks page](https://policies.google.com/privacy/frameworks?hl=en&gl=ES), effective 2025-08-23).

### Gemini in Workspace

- **Contract:** the Gemini app is a core service for most editions, under the customer's Workspace agreement and the [CDPA](https://cloud.google.com/terms/data-processing-addendum). Google is processor and the customer is controller or processor ([Workspace Privacy Hub](https://knowledge.workspace.google.com/admin/generative-ai/generative-ai-in-google-workspace-privacy-hub?hl=en), updated 2026-12-10).
- **Older or basic editions differ:** on Business Base, Essentials Starter, G Suite Basic and G Suite Business, the Gemini app is an "Additional Product" under other terms ([Services Summary](https://workspace.google.com/intl/en/terms/user_features/), note 7).
- **Training:** section 12.11 of the [Service Specific Terms](https://workspace.google.com/intl/en/terms/service-terms/) (modified 2026-12-07) bars training on Customer Data without permission.
- **Third-party caveat:** the Privacy Hub promises no human review without permission. It also says using third-party apps with Gemini falls under different terms and outside that article. We can't tell whether its promises cover content from a third-party MCP server.
- **Retention:** admins choose 3, 18 or 36 months for the Gemini app. The default is 18. With history off, chats are kept for up to 72 hours. Gemini in other Workspace apps keeps prompts from 90 days to indefinitely, as admins decide.
- **EU residency:** [Data Regions](https://knowledge.workspace.google.com/admin/compliance/data-covered-by-data-regions?hl=en) (updated 2026-12-17) can hold Gemini prompts and responses in Europe. Business Standard, Business Plus and Enterprise Standard cover storage only. Enterprise Plus, or a paid add-on, also covers processing. Business Starter isn't on the list.
- **Connecting:** unclear. The custom apps offered to personal accounts [aren't available to work accounts](https://support.google.com/gemini/answer/17209137?hl=en). MCP links announced for Workspace cover a [named list of partners](https://workspaceupdates.googleblog.com/2026/09/connect-to-more-tools-with-gemini-in-Google-Workspace.html) (2026-09-15). The [Gemini Admin console page](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-the-gemini-admin-console) (2026-12-22) says admins can manage connectors for Gemini in supported Workspace apps, and separately that they can connect custom MCP servers. It doesn't say whether those servers reach the Workspace apps. Its connector menus appear only when the organisation has a Team plan.

### Team plan

- **Contract:** Google's own pages conflict.
  - The [Services Summary](https://workspace.google.com/intl/en/terms/user_features/) calls it a Google Cloud service under the Google Cloud Terms.
  - The Workspace Privacy Hub says it falls under the Google Terms of Service, the Google Privacy Policy and the Business Edition terms.
  - Those [Business Edition terms](https://cloud.google.com/terms/gemini-enterprise/business) say they don't apply to Gemini for business.
  - The Business Edition terms also promise a Google data processing addendum, so a DPA appears to apply on either reading.
  - **Inference:** the Cloud terms and the CDPA most likely apply, because the Services Summary is a contract document and section 33 of the [Cloud Service Specific Terms](https://cloud.google.com/terms/service-terms) names Team plans. Ask Google to confirm in writing.
- **Training:** none without permission ([Team security page](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/security-and-data), 2026-12-19).
- **Retention:** the version included with Workspace keeps chats until users delete them, and admins can't set a shorter period ([admin page](https://knowledge.workspace.google.com/admin/generative-ai/gemini-for-business/about-the-gemini-admin-console), 2026-12-22). The version sold alone deletes inactive chats after 60 days. "Google Frontier Models" also log prompts and responses for up to 30 days.
- **Location:** global only, with no residency controls. Workspace Data Regions settings don't apply.
- **Other gaps:** ISO and SOC certifications don't cover it. Google Vault doesn't cover its chats, and data loss rules don't cover connector data.
- **Connecting:** an admin can [add a custom MCP server](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server).

### Enterprise (new)

- **Contract:** [Google Cloud Service Specific Terms](https://cloud.google.com/terms/service-terms), section 33 (modified 2026-12-20). Section 18 bars training on Customer Data without permission. **Inference:** the CDPA applies, because it covers Google Cloud services.
- **Retention:** we found no stated period for chats. "Google Frontier Models" keep prompts and responses for up to 30 days for automated safety checks (section 34).
- **Location:** [global only](https://docs.cloud.google.com/gemini-enterprise/client/enterprise/locations) (2026-12-19), with no residency or regional processing commitment. This conflicts with the Team security page, which suggests upgrading to Enterprise for residency.
- **Connecting:** an admin can [add a custom MCP server](https://docs.cloud.google.com/gemini-enterprise/client/enterprise/admin/custom-mcp-server).

### Enterprise (Classic)

- **Contract and training:** the same Google Cloud terms.
- **Location:** an [`eu` multi-region](https://docs.cloud.google.com/gemini/enterprise/docs/locations) covers storage and model processing, including for connectors, with limits. Some models send traffic to the global endpoint after a warning.
- **Connecting:** [custom MCP servers](https://docs.cloud.google.com/gemini/enterprise/docs/connectors/custom-mcp-server/set-up-custom-mcp-server) are blocked by a default policy until an admin allows them.
- **Availability:** we didn't confirm whether new customers can still buy Classic.

## Details: ChatGPT

### Personal

- **Contract and controller:** OpenAI Ireland, for people in the EEA ([Terms of Use](https://openai.com/policies/eu-terms-of-use/), updated 2026-01-16; [Privacy Policy](https://openai.com/policies/eu-privacy-policy/), updated 2026-08-24). The terms allow for business use in an addendum, but it covers liability, indemnity and governing law, not data processing.
- **Training:** OpenAI may train on information accessed from apps if "Improve the model for everyone" is on ([apps help page](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt)). The user must [opt out](https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance). Sending feedback can still release the whole conversation for training. Temporary chats aren't used.
- **Memory:** if on, ChatGPT may remember information accessed from an app (apps help page).
- **Retention:** chats stay until deleted, then go within 30 days, unless already de-identified or needed for security or legal reasons ([help page](https://help.openai.com/en/articles/8983778-chat-and-file-retention-in-chatgpt)).
- **Human review:** authorised staff and service providers may access content for abuse, support, legal matters, and model improvement unless the user opted out ([help page](https://help.openai.com/en/articles/7039943-how-openai-handles-data-in-consumer-services)).
- **Location:** the US and other countries outside the EEA, relying on adequacy decisions and standard contractual clauses (Privacy Policy, section 10).
- **Connecting:** the [MCP help page](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) names only Business and Enterprise/Edu. The [developer page](https://developers.openai.com/api/docs/guides/custom-mcp-server.md) mentions personal plugins without naming a plan.

### Business, Enterprise and Edu

- **Contract:** the [Services Agreement](https://openai.com/policies/services-agreement/), effective 2026-01-01, bars using Customer Content to improve the services unless the customer agrees. The apps help page confirms that this default covers information from apps.
- **DPA:** the [DPA](https://openai.com/policies/data-processing-addendum/), effective 2026-01-01, is part of that agreement. OpenAI Ireland is processor for EEA customers. It says no sensitive data is intended to be transferred, unless a user includes it unexpectedly.
- **Retention and review:** see [Enterprise privacy](https://openai.com/enterprise-privacy/) (updated 2026-01-08). Admins control retention. Business allows specialised contractors to review content for abuse. The Enterprise and Edu wording is narrower.
- **Business residency:** a storage region can be chosen only when creating a workspace. It doesn't cover processing. With a non-US region, a copy of every prompt and response is still stored in the US for a limited time ([help page](https://help.openai.com/en/articles/20001418-where-your-chatgpt-business-content-is-stored)).
- **Enterprise and Edu residency:** Europe is offered for storage and, for eligible customers, model processing. Data handled outside OpenAI through apps and MCP may be stored elsewhere ([help page](https://help.openai.com/en/articles/9903489-data-residency-and-inference-residency-for-chatgpt)).

OpenAI's help pages show only relative update dates, so none is given here.

## What the law and regulators say

### Staff using personal AI accounts

- **AEPD guide for users of AI assistants**, [2026-10-27](https://www.aepd.es/prensa-y-comunicacion/notas-de-prensa/la-aepd-publica-un-decalogo-para-delegar-tareas-en-asistentes). At work, it says to use only assistants the organisation has authorised, and to connect only the accounts, apps and data it has authorised. It says not to connect work email or documents to a personal AI account. Data about clients, patients and students stays the organisation's responsibility, and staff answer for how they use it.
- **AEPD advice on AI tools**, [January 2026](https://www.aepd.es/guias/recomendaciones-ia-aepd.pdf). It says to follow the organisation's policies, to leave out confidential data and data about its staff or clients, and to remove details that identify other people, especially minors.
- **AEPD's own internal policy**, [summary, January 2026](https://www.aepd.es/guias/sumario-recomendaciones-iag-aepd.pdf). This binds the AEPD, not other employers. It bars unregistered AI tools. For external tools, it calls for business versions, contract clauses against data reuse, and checks on data location and retention.
- **EDPB:** we found no EDPB guidance on staff using personal AI accounts.

### Who is responsible

- **Staff act under the employer.** They may process personal data only on the controller's instructions (GDPR [Articles 29 and 32(4)](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)).
- **The employer is normally the controller** for what staff do in its activities, and must have suitable measures in place, such as training. Staff who use the data for their own purposes can become controllers themselves ([EDPB Guidelines 07/2020](https://www.edpb.europa.eu/system/files/2023-10/EDPB_guidelines_202007_controllerprocessor_final_en.pdf), paragraphs 19 and 88).
- **The household exemption** covers purely personal activity with no link to professional activity (Article 2(2)(c), recital 18). **Inference:** looking up work Threads falls outside it.
- **A processor needs a contract.** The controller may use only processors with sufficient guarantees, under a binding contract with set terms (Article 28(1) and (3)).
- **An AI vendor can be either.** An [expert report for the EDPB](https://www.edpb.europa.eu/system/files/2025-04/ai-privacy-risks-and-mitigations-in-llms.pdf) (2025) says a provider becomes a controller when it keeps data for its own purposes, such as improving models. The report states that it isn't the EDPB's official position.
- **Inference:** with a personal account, the vendor acts under its contract with the staff member, as its own controller. No Article 28 contract ties it to the employer. Sending Ping data there would look like a disclosure to a separate controller, which needs its own legal basis.
- **Confidentiality:** Spanish law places a duty of confidentiality on everyone involved in processing, even after they leave ([LOPDGDD](https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673), Article 5).

### International transfers

- Personal data may leave the EEA only under Chapter V of the GDPR (Article 44), for example with an adequacy decision or standard contractual clauses.
- There is a transfer when an exporter subject to the GDPR makes data available to a separate importer in a third country ([EDPB Guidelines 05/2021](https://www.edpb.europa.eu/system/files/2023-02/edpb_guidelines_05-2021_interplay_between_the_application_of_art3-chapter_v_of_the_gdpr_v2_en_0.pdf)). **Inference:** all three vendors contract through an Irish company in the EEA, so the first step may not itself be a transfer. The vendor's onward move to the US would be.
- The EU-US Data Privacy Framework, an adequacy decision for certified US companies, survived a challenge in the General Court on 2025-09-03. An appeal, C-703/25 P, was [lodged on 2025-10-31](https://eur-lex.europa.eu/eli/C/2025/6610/oj/eng). We found no ruling on it.
- For AI agents, the AEPD says extra transfers need Chapter V guarantees and must be recorded and disclosed ([AEPD agentic AI guidance](https://www.aepd.es/en/guides/agentic-artificial-intelligence.pdf), February 2026).

### Impact assessments (DPIAs)

- A DPIA is required when processing is likely to be high risk, especially with new technology (Article 35(1)).
- The [AEPD list](https://www.aepd.es/documento/listas-dpia-es-35-4.pdf) says most processing that meets two or more of its criteria needs one. Criteria that could be relevant here:
  - data about vulnerable people, including children under 14;
  - new technology, or a new use of existing technology;
  - special categories of data, such as health;
  - large-scale processing.
- The [EU guidelines behind that list](https://ec.europa.eu/newsroom/article29/redirection/document/47711) (WP248) also count children and employees as vulnerable.
- Whether this feature needs a DPIA is a decision for the controller and its adviser. Both company DPAs we read for Claude and ChatGPT offer help with one, and so does Google's CDPA.

### Children's data

- Children's data merits specific protection (recital 38).
- We found no GDPR rule that bans putting children's data into an AI tool. The general rules apply, with more weight on risk.
- The age of consent is 14 in Spain (LOPDGDD, Article 7). That matters only where consent is the legal basis.

## Unknowns

1. Whether a Claude answer that repeats Thread text counts as conversation data that may be used for training on a personal account.
2. Which Anthropic text prevails: the help page's connector exclusion or the newer, broader Privacy Policy.
3. Whether Google's Workspace promises on review and training cover content from a third-party MCP server.
4. Whether Gemini in Workspace can use a custom MCP server.
5. Which contract governs the Team plan, given Google's conflicting pages.
6. Chat retention on Gemini Enterprise, new and Classic. Human review on the Team plan, both Enterprise products and Claude Team and Enterprise.
7. Whether personal ChatGPT accounts in Spain can add a custom MCP server.
8. When personal Gemini custom apps will reach the EEA, or work accounts.
9. How long the US copy of ChatGPT Business content is kept. OpenAI says "a limited time".
10. The default state of the Gemini chat content training setting for a new account in Spain.
11. How the AEPD would treat an employer that offers a link to personal AI accounts. We found no decision on this.

## Questions this raises

- Which Gemini product would Staff members connect from? That decides retention, EU residency and whether Ping can connect at all.
- Can personal accounts stay in scope, given Claude's consumer terms and the AEPD's advice?
- Can Ping's server tell a company account from a personal one, so it could allow only company accounts?
- Should some content, such as Threads about children, never reach a Connected app?
