import AddIcon from "@mui/icons-material/Add";
import FixIcon from "@mui/icons-material/BugReport";
import React from "react"; // eslint-disable-line no-unused-vars -- Required by the classic JSX build.
import {useTranslation} from "react-i18next";
import {connect, useDispatch} from "react-redux";
import {Link} from "react-router-dom";
import FlexFabComponent from "../components/FlexFabComponent";
import ItemPlaceholderComponent from "../components/ItemPlaceholderComponent";
import LazyListComponent from "../components/LazyListComponent/LazyListComponent";
import MentionedTextComponent from "../components/MentionedTextComponent";
import MutualSubscribeItem from "../components/MutualComponent/MutualSubscribeItem";
import NavigationToolbar from "../components/NavigationToolbar";
import ProgressView from "../components/ProgressView";
import {matchRole, useBackend, useCurrentUserDataValue, useDatabase, UserRole} from "../controllers";
import {usePages} from "../controllers/General";
import {mentionTags, mentionUsers} from "../controllers/mentionTypes";
import notifySnackbar from "../controllers/notifySnackbar";
import {normalizeSortName} from "../controllers/UserData";
import Button from "../controls/Button/Button";
import Select from "../controls/Select/Select";
import TextField from "../controls/TextField/TextField";
import baseStyles from "../themes/Base.module.css";
import tagsReducer from "./tagsReducer";

const Tags = (props) => {
    const {
        enableRebuild = false,
        forceMode,
        mode: inheritMode = "all",
        filter,
        equals,
        fabLabel = "Add tag",
        noItemsComponent = <ItemPlaceholderComponent skeleton={true} pattern={"flat"} label={"No tags found"}/>,
        ItemProps = {counter: true}
    } = props;
    const backend = useBackend();
    const currentUserData = useCurrentUserDataValue();
    const database = useDatabase();
    const dispatch = useDispatch();
    const pages = usePages();
    const {t} = useTranslation();

    const isCurrentUserAdmin = matchRole([UserRole.ADMIN], currentUserData);
    const mode = forceMode || inheritMode;

    const itemComponent = item => {
        return <MutualSubscribeItem
            {...ItemProps}
            counter={true}
            key={item.id}
            data={item}
            type={"tag"}
            typeId={"watching"}
            unsubscribeLabel={null}
        />
    }

    const handleMode = evt => {
        dispatch({type: tagsReducer.MODE, mode: evt.target.value, filter});
    }

    const handleFilter = evt => {
        // setState({...state, filter: evt.target.value})
        dispatch({type: tagsReducer.MODE, mode, filter: evt.target.value});
    }
    const onRebuild = () => {
        backend.request("database.rebuild", ["tag"])
            .then(({result = "Complete"}) => notifySnackbar(result))
            .catch(notifySnackbar)
            .finally(() => dispatch(ProgressView.HIDE));
    }

    const modeOptions = [
        {label: "All", value: "all"},
        {label: "Hidden", value: "hidden"},
    ];

    const itemTransform = item => {
        return {
            key: item.key,
            value: {
                ...item.value,
                message: <MentionedTextComponent
                    key={item.key}
                    maxLength={25}
                    mentions={[mentionTags, mentionUsers]}
                    text={item.value.description || null}
                />,
                timestamp: null,
            },
            userData: {
                image: item.value.image,
                initials: item.value.label || item.value.id,
                name: item.value.label || item.value.id,
            }
        }
    };
    let cursor;
    switch (mode) {
        case "all":
            cursor = database.cursor(["tag", "tag_id"], {
                equalTo: equals,
                orderBy: ["_sort_name"],
                start: filter && !equals ? normalizeSortName(filter) : undefined
            });
            break;
        case "hidden":
            cursor = database.cursor(["tag", "tag_id"], {
                equalTo: true,
                orderBy: ["hidden"]
            });
            break;
        case "uid":
            cursor = database.cursor(["tag", "tag_id"], {
                equalTo: equals,
                orderBy: ["uid"],
                start: filter && !equals ? normalizeSortName(filter) : undefined
            });
            break;
        default:
    }

    return <>
        <NavigationToolbar
            backButton={null}
            rightButton={isCurrentUserAdmin && enableRebuild
                ? <Button
                    aria-label={t("Common.Rebuild tags")}
                    color={"secondary"}
                    icon={<FixIcon/>}
                    onClick={onRebuild}
                    title={t("Common.Rebuild tags")}
                    variant={"text"}
                />
                : undefined}
        >
            <Select
                color={"secondary"}
                onChange={handleMode}
                options={modeOptions}
                value={mode}
            />
            {mode === "all" && <TextField
                onChange={handleFilter}
                placeholder={"Search"}
                value={filter}
            />}
        </NavigationToolbar>
        <div className={baseStyles.content}>
            <LazyListComponent
                cursor={cursor}
                ItemComponent={itemComponent}
                itemTransform={itemTransform}
                noItemsComponent={noItemsComponent}
                placeholder={<ItemPlaceholderComponent skeleton={true} pattern={"flat"}/>}
            />
        </div>
        <Link
            to={pages.newtag.route}
            key={pages.newtag.route}>
            <FlexFabComponent
                icon={<AddIcon/>}
                label={fabLabel}
            />
        </Link>
    </>
};

const mapStateToProps = ({tags}) => ({
    mode: tags.mode,
    filter: tags.filter,
});

export default connect(mapStateToProps)(Tags);
