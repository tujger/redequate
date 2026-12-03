import {vi} from "vitest";
import DatabaseBase from "../../common/DatabaseBase";
import DatabaseCursor from "../../common/DatabaseCursor";

it("retains array cursor paths", () => {
    const database = new DatabaseBase();
    const path = ["records", {owner: "a"}, "record_id"];
    expect(database.cursor(["records"], {group: "Records"}).path).toEqual(["records"]);
    expect(database.cursor(path).path).toEqual(path);
    expect(database.cursor([]).path).toEqual([]);
});

it("passes its backend and database to cursors created from paths", async () => {
    const backend = {request: vi.fn().mockResolvedValue(null)};
    const database = new DatabaseBase();
    database.setBackend(backend);
    const status = DatabaseCursor.prototype.status;
    const statusCall = vi.spyOn(DatabaseCursor.prototype, "status").mockImplementation(function () {
        expect(this._backend).toBe(backend);
        expect(this._database).toBe(database);
        return status.call(this);
    });
    try {
        const cursor = database.cursor(["records"]);
        expect((await cursor.status()).state).toBe("ready");
        expect(statusCall).toHaveBeenCalledOnce();
        expect(backend.request).toHaveBeenCalledExactlyOnceWith("database.read", ["meta", {setting: `cursor:${cursor.id}`}]);
    } finally {
        statusCall.mockRestore();
    }
});

it("uses distinct checkpoint keys for cursors on the same path", async () => {
    const backend = {request: vi.fn().mockResolvedValue(null)};
    const path = ["chats", {chat_id: "room-1"}, "message_id"];
    for (const id of ["first", "second"]) {
        expect(await new DatabaseCursor(path, {id}, {backend}).status()).toMatchObject({
            userId: null, state: "ready"
        });
    }
    expect(backend.request.mock.calls).toEqual([
        ["database.read", ["meta", {setting: "cursor:first"}]],
        ["database.read", ["meta", {setting: "cursor:second"}]]
    ]);
});

it("rejects root all() before reading checkpoint status", async () => {
    const backend = {request: vi.fn()};
    const cursor = new DatabaseCursor([], {}, {backend});
    await expect(cursor.all()).rejects.toMatchObject({
        code: "database/invalid-argument",
        message: "Cursor all() requires a non-empty path."
    });
    expect(backend.request).not.toHaveBeenCalled();
});
