# PROTOTYPE: Connected app search

Throwaway, never merged. It answers [Can Ping's search answer the questions Staff members will really ask?](https://github.com/sparklanguages/ping/issues/267)

A read-only MCP server over stdio, on Ping's real queries and row-level security, acting as the seeded Staff member Pablo. All data is fake and lives in the scratch database `ping_proto_connected_app`, which `seed.ts` wipes and rebuilds.

    pnpm db:up
    cd apps/server
    npx tsx src/db/prototype-connected-app/seed.ts
    claude mcp add ping-prototype -e PROTO_VARIANT=b -- npx tsx "$PWD/src/db/prototype-connected-app/server.ts"

`PROTO_VARIANT=b` is the better version: search takes several wordings in one call, and lists carry the latest Thread Response. Leave it out for search as the app has it today. `PROTO_LOG=<file>` records each tool call.

## "Which room did Bob say had a broken aircon?"

The latest report is Room 14, where Bob wrote "AC" in a Thread Response and only the title names the room.

| Version | Named Room 14 |
| --- | --- |
| One keyword search per call | 0 of 6 runs |
| Several wordings per call | 6 of 6 runs |

Half the runs in each row used Claude Sonnet and half Claude Haiku. Two of the first row's runs also had shorter tool descriptions. Gemini and ChatGPT weren't tried.
