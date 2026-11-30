const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
    readJsonFile, saveJsonFile, resolveDataDirectory,
    initializeStorage, validateSelections
} = require("../storage");

function temporaryDirectory(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "javafromzero-test-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return directory;
}

const enrollment = { email: "test@example.com", classId: "group-a" };
const availability = { email: "other@example.com", days: ["Monday"], startTime: "18:00", endTime: "19:00", notes: "" };

test("fresh storage creates empty account and selection files", t => {
    const directory = temporaryDirectory(t);
    const { usersFile, selectionsFile } = initializeStorage(directory);
    assert.deepEqual(readJsonFile(usersFile), []);
    assert.deepEqual(readJsonFile(selectionsFile), { enrollments: [], availability: [] });
});

test("legacy migration preserves records and does not repeat after restart", t => {
    const directory = temporaryDirectory(t);
    const users = [{ name: "Test", email: enrollment.email, password: "synthetic-hash" }];
    saveJsonFile(path.join(directory, "users.json"), users);
    saveJsonFile(path.join(directory, "enrollments.json"), [enrollment]);
    saveJsonFile(path.join(directory, "availability.json"), [availability]);
    const { usersFile, selectionsFile } = initializeStorage(directory);
    assert.deepEqual(readJsonFile(usersFile), users);
    assert.deepEqual(readJsonFile(selectionsFile), { enrollments: [enrollment], availability: [availability] });
    const next = { enrollments: [], availability: [availability, { ...availability, email: enrollment.email }] };
    saveJsonFile(selectionsFile, validateSelections(next));
    initializeStorage(directory);
    assert.deepEqual(readJsonFile(selectionsFile), next);
    assert.deepEqual(readJsonFile(path.join(directory, "enrollments.json")), [enrollment]);
});

test("conflicting legacy records fail without overwriting originals", t => {
    const directory = temporaryDirectory(t);
    saveJsonFile(path.join(directory, "users.json"), []);
    saveJsonFile(path.join(directory, "enrollments.json"), [enrollment]);
    saveJsonFile(path.join(directory, "availability.json"), [{ ...availability, email: enrollment.email }]);
    assert.throws(() => initializeStorage(directory), /conflicting/);
    assert.equal(fs.existsSync(path.join(directory, "selections.json")), false);
    assert.deepEqual(readJsonFile(path.join(directory, "enrollments.json")), [enrollment]);
});

test("invalid existing JSON fails instead of silently resetting records", t => {
    const directory = temporaryDirectory(t);
    const { selectionsFile } = initializeStorage(directory);
    fs.writeFileSync(selectionsFile, "invalid JSON");
    assert.throws(() => initializeStorage(directory), SyntaxError);
    assert.equal(fs.readFileSync(selectionsFile, "utf8"), "invalid JSON");
});

test("failed serialization preserves original file", t => {
    const directory = temporaryDirectory(t);
    const file = path.join(directory, "test.json");
    saveJsonFile(file, [enrollment]);
    const circular = {}; circular.self = circular;
    assert.throws(() => saveJsonFile(file, circular));
    assert.deepEqual(readJsonFile(file), [enrollment]);
    assert.deepEqual(fs.readdirSync(directory), ["test.json"]);
});

test("production requires a pre-created absolute path outside app directory", t => {
    const directory = temporaryDirectory(t);
    const app = path.join(directory, "app");
    const outside = path.join(directory, "private-data");
    fs.mkdirSync(path.join(app, "public"), { recursive: true });
    fs.mkdirSync(outside);
    assert.throws(() => resolveDataDirectory(app, undefined, true), /absolute/);
    assert.throws(() => resolveDataDirectory(app, path.join(app, "data"), true), /outside/);
    assert.throws(() => resolveDataDirectory(app, "public/data", false), /outside/);
    assert.throws(() => resolveDataDirectory(app, path.join(directory, "missing"), true));
    assert.equal(resolveDataDirectory(app, outside, true), fs.realpathSync(outside));
    assert.equal(resolveDataDirectory(app, undefined, false), fs.realpathSync(path.join(app, "data")));
});
