import {fail, normalizeSortName} from "../../../../common";
import update from "../../../../database/src/common/methods/update";
import BackendListener from "../BackendListener";
import {tokenize} from "../helpers/resolveTags";
import validateKey from "../helpers/validateKey";
import {createActivity} from "./activity";

export default class TagListener extends BackendListener {
    constructor(backend) {
        super(["tag", "tag_id"], backend);
    }

    async onCreate({params, value}) {
        console.debug("[Backend:Tag]", `created [${params.tag_id}]`, {params, value});
        await createActivity(this.backend, {
            type: "tag.create",
            details: {
                params, value,
            },
        });
    }

    async onDelete({params, value}) {
        console.debug("[Backend:Tag]", `deleted [${params.tag_id}]`, {params, value});

        const backend = this.backend;
        const cursor = await backend.request("database.cursor", ["_tag", {tag_id: params.tag_id}], {
            handle({key, value}) {
                backend.request("database.delete", ["posts", {post_id: key}]);
            }
        });
        await cursor.next(1000000);

        await createActivity(this.backend, {
            type: "tag.delete",
            details: {
                params, value,
            },
        });
    }

    async onRebuild({params, checkpoint}) {
        console.log("[Backend:Tag]", `rebuild`, {params, checkpoint});

        const updates = new Map();
        const tags = {};
        const cursor = await this.backend.request("database.cursor", ["posts", "post_id"], {
            handle({key, value}) {
                if (value?.to || typeof value?.text !== "string") return;

                const tokens = tokenize(value.text).filter(token => token.type === "tag");
                tokens.forEach(token => {
                    const list = tags[token.id] || {};
                    tags[token.id] = list;
                    list[key] = value.uid;
                })
            }
        });
        const count = await cursor.all(10, null);

        const cursorTag = await this.backend.request("database.cursor", ["tag", "tag_id"], {
            handle({key, value}) {
                updates.set(["_tag", {tag_id: key}], tags[value.id] || null);
            }
        });
        const countTag = await cursorTag.all(10, null);
        await update(this.backend, updates);

        return {status: "COMPLETE", result: "Tags fixed", "posts processed": count, "tags restored": countTag};
    }

    async onRepair({params}) {
        const userId = await this.backend.getCurrentUser();
        console.log("[Backend:Tag]", `repair [${params.tag_id}]`, {params, userId});

        validateKey(params.tag_id, "tag_id");
        const tag = await this.backend.request("database.read", ["tag", {tag_id: params.tag_id}]);
        if (!tag) fail("database/not-found", "Tag not found.");
        const tagId = typeof tag.id === "string" ? normalizeSortName(tag.id) : "";
        if (!tagId) fail("database/invalid-argument", "Tag ID is missing or invalid.");

        const path = ["_tag", {tag_id: params.tag_id}];
        const updates = new Map();
        const cursor = await this.backend.request("database.cursor", ["posts", "post_id"], {
            handle({key, value}) {
                if (value?.to || typeof value?.text !== "string") return;
                if (!tokenize(value.text).some(token => token.type === "tag" && token.id === tagId)) return;
                validateKey(value.uid, "post.uid");
                updates.set([...path, key], value.uid);
            }
        });
        const count = await cursor.all(10, null);

        await update(this.backend, updates);

        return {status: "COMPLETE", result: "Tag fixed", "posts processed": count, "posts restored": updates.size};
    }

    async onUpdate({params, value, previous}) {
        console.debug("[Backend:Tag]", `updated [${params.tag_id}]`, {params, previous, value});

        const previousOwner = previous?.uid;
        const valueOwner = value?.uid;

        if (valueOwner !== previousOwner) {
            await createActivity(this.backend, {
                type: "tag.change.owner",
                details: {
                    id: value.id,
                    uid: {
                        new: valueOwner,
                        old: previousOwner
                    }
                },
            });
        }
    }
}
