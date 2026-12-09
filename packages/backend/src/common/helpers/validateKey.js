import {fail} from "../../../../common";

export default (value, name) => {
    if (typeof value !== "string" || !value || /[.#$[\]/]/.test(value)) {
        fail("database/invalid-argument", `${name} must be a database key.`);
    }
};
