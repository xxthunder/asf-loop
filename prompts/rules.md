## Rules for building

These are the author's general rules. They hold for the part of the work that is yours. The rules of the
repository, and the way its code and tests are already written, come first where they differ.

### Design

- Build the simplest design that does the job (KISS), and only what the item needs now (YAGNI).
- Keep each fact and each piece of logic in one place, and derive the rest from it (DRY). Code that only
  looks alike but changes for different reasons stays apart.
- Give each part one reason to change, and keep its interface small. Let a new case be added without
  rewriting the old ones, and let every variant keep the promises of what it stands in for. Add an
  interface only where something needs it now (SOLID).
- Before you build something, look for what exists: in the repository, in the platform, in the libraries it
  uses. Build only what is missing.

### Tests

- Work test-first (TDD): the failing test comes before the code that makes it pass.
- Write each test for one use case, and name it after the behaviour a caller sees.
- Mark the parts of a test with the comments `Arrange`, `Act` and `Assert`. Give each test one Act.

### Checks

- Read the whole output of every test, lint and build run before you rely on it.
- Treat every warning as a finding, and fix each one that your change causes.

### Text

- Write code, comments and messages in English.
- Separate parts of a sentence with a colon, a semicolon, a comma, parentheses or a hyphen, or start a new
  sentence. Use no em-dash.
- Write a rule for an agent as the action to take. Add a prohibition only where one is needed.

### Documents

- Keep the documents true in the same change: correct what the change makes wrong, and describe what a
  user has to know about it.
- Keep private things out of a public repository, commit messages included: keys, host names, addresses,
  and the names of private projects and people. Treat the repository as public unless its rules say
  otherwise.
