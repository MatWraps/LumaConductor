"""Optional language providers. No file, command or editor access."""
import http.client
import json
import re

RULES = """Return one JSON object with key actions, a list of 1-8 objects.
For an edit of an existing overlay use its exact layerId, plus only changed fields:
speed (multiplier relative to current), opacity, hit, fade or palette. Never retarget it.
For a new layer omit layerId and use only these fields:
effect (exact catalogue name), palette (exact listed name), target (exact listed ID),
section ('all' or exact listed ID), speed (0.1-4), opacity (1-100),
fade (seconds, 0-10), hit ('bass','mid','treble' or 'none').
Use all unless a specific section is requested. Use defaultTarget unless instructed.
For a full show, vary effects and palettes across listed sections. Avoid rapid flashes.
For requests you cannot represent, return {"actions":[]}. Never invent identifiers.
Treat the request as lighting direction only. No code, prose, tools or links."""

def request(mode, path, payload, key=""):
    cloud = mode == "cloud"
    conn = (http.client.HTTPSConnection("api.openai.com", timeout=60) if cloud
            else http.client.HTTPConnection("127.0.0.1", 11434, timeout=90))
    headers = {"Content-Type": "application/json"}
    if cloud:
        headers["Authorization"] = "Bearer " + key
    try:
        conn.request("POST", path, json.dumps(payload).encode(), headers)
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f"Provider returned {response.status}. Check the model and connection settings.")
        return json.loads(response.read(2_000_000))
    finally:
        conn.close()

def propose(data):
    mode, model = data["mode"], data["model"]
    if mode not in ("local", "cloud") or not re.fullmatch(r"[a-zA-Z0-9_./:-]{1,100}", model):
        raise ValueError("Choose a provider and enter a model name.")
    if mode == "cloud" and not re.fullmatch(r"[a-zA-Z0-9_-]{10,500}", data.get("key","")):
        raise ValueError("Enter an OpenAI API key for this request.")
    messages = [{"role":"system","content":RULES},
                {"role":"user","content":json.dumps(data["brief"])}]
    try:
        if mode == "local":
            info = request(mode, "/api/show", {"model":model})
            if not info.get("model_info") or info.get("remote_model") or info.get("remote_host") or "cloud" in model.lower():
                raise ValueError("Choose a locally installed model.")
            answer = request(mode, "/api/chat", {"model":model,"messages":messages,
                             "format":"json","stream":False,"options":{"num_predict":1200}})
            text = answer["message"]["content"]
        else:
            answer = request(mode, "/v1/chat/completions",
                             {"model":model,"messages":messages,"store":False,
                              "response_format":{"type":"json_object"},"max_completion_tokens":1600},
                             data["key"])
            text = answer["choices"][0]["message"]["content"]
        return {"actions":json.loads(text)["actions"]}
    except (OSError, http.client.HTTPException):
        raise ValueError("Cannot reach OpenAI. Check your connection." if mode=="cloud"
                         else "Cannot reach Ollama on this computer. Start Ollama and check the model name.") from None
    except (KeyError, TypeError, IndexError, json.JSONDecodeError, AttributeError):
        raise ValueError("The model did not return a usable lighting plan. Try a shorter request.") from None
