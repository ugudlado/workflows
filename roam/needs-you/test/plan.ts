// A plan as `task` writes one, for pictures.
export const PLAN = `## In short

\`GET /hello?name=Ada\` answers \`Hello, Ada!\`. Without a name it answers \`Hello, world!\`, as it does today.

## Acceptance criteria

1. \`GET /hello?name=Ada\` answers 200 with \`{ "message": "Hello, Ada!" }\`.
2. \`GET /hello\` and \`GET /hello?name=\` answer \`Hello, world!\`.
3. Spaces around the name are cut off; a name longer than 80 characters answers 400.
4. The name is sent back as text only: \`<b>\` stays \`<b>\`, it is never markup.
5. \`npm test\` passes, with a test for each case above.

## Approach

The route is in \`src/routes/hello.ts\` and is 9 lines today. It reads nothing from the request. Read \`name\` from the query, trim it, and check its length at the edge, where the other routes check their input. No new dependency: the framework already parses the query and answers JSON.

The alternative, a path parameter (\`/hello/:name\`), would break callers of \`/hello\` that send a query today, so it is not taken.

## Tasks

1. Read and check \`name\` in \`src/routes/hello.ts\`.
2. Add the four cases to \`test/hello.test.ts\`.
3. Say in \`README.md\` what the query does.

## Risks

Two callers print the message as it is. A name with a line break would reach their logs; task 1 removes control characters.`;

export const REVIEW =
	"Sound and small. Task 1 also needs to say what happens with two name parameters: take the first.";
