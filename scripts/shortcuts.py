"""Generate the three Folio URL actions using macOS Shortcuts' sharing tool."""
from pathlib import Path
import plistlib
import subprocess
from tempfile import TemporaryDirectory
from uuid import uuid4


def action(name, **parameters):
    return {"WFWorkflowActionIdentifier": "is.workflow.actions." + name,
            "WFWorkflowActionParameters": parameters}


def previous(uid, label):
    return {"Type": "ActionOutput", "OutputUUID": uid, "OutputName": label}


def workflow(prompt, suffix):
    ask, encode, link = (str(uuid4()).upper() for _ in range(3))
    url = "folio-notes://" + suffix
    return {
        "WFWorkflowClientVersion": "2605",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowTypes": [],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem"],
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": 463140863, "WFWorkflowIconGlyphNumber": 59511},
        "WFWorkflowActions": [
            action("ask", WFAskActionPrompt=prompt, WFInputType="Text", UUID=ask),
            action("urlencode", WFEncodeMode="Encode", UUID=encode,
                   WFInput={"WFSerializationType": "WFTextTokenAttachment",
                            "Value": previous(ask, "Provided Input")}),
            action("url", UUID=link,
                   WFURLActionURL={"WFSerializationType": "WFTextTokenString",
                                   "Value": {"string": url + "\ufffc",
                                             "attachmentsByRange": {
                                                 "{%d, 1}" % len(url): previous(encode, "URL Encoded Text")}}}),
            action("openurl", WFInput={"WFSerializationType": "WFTextTokenAttachment",
                                       "Value": previous(link, "URL")})
        ]
    }


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "build" / "Shortcuts"
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp:
        for name, prompt, url in [
                ("新建任务", "任务名称", "task?text="),
                ("追加到今天", "追加到今天的日记", "daily?text="),
                ("打开文档", "文档的完整标题", "open?title=")]:
            source = Path(tmp) / "action.shortcut"
            source.write_bytes(plistlib.dumps(workflow(prompt, url), fmt=plistlib.FMT_BINARY))
            result = Path(tmp) / ("折页 - " + name + ".shortcut")
            subprocess.run(["/usr/bin/shortcuts", "sign", "--mode", "anyone",
                            "--input", str(source), "--output", str(result)], check=True)
            (output / result.name).write_bytes(result.read_bytes())
            result.unlink()
            print(output / result.name)
