"""Loopback-only launcher. No secrets in command lines or project files."""
import argparse
from getpass import getpass
import os

import uvicorn


def enable(provider="openai"):
    os.environ["LENS_PROVIDER"]=provider
    if provider=="tok":
        if not os.getenv("TOK_API_KEY"):
            os.environ["TOK_API_KEY"]=getpass("Tok API key (hidden): ").strip()
        if not os.environ["TOK_API_KEY"]:
            raise SystemExit("No key provided.")
        os.environ["LENS_LIVE"]="1"
        return
    if not os.getenv("OPENAI_API_KEY"):
        os.environ["OPENAI_API_KEY"] = getpass("OpenAI API key (hidden): ").strip()
    if not os.environ["OPENAI_API_KEY"]:
        raise SystemExit("No key provided.")
    os.environ["LENS_LIVE"] = "1"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--provider",choices=["openai","tok"],default="openai")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    if args.live:
        enable(args.provider)
    else:
        os.environ.pop("LENS_LIVE", None)
    uvicorn.run("app:app", host="127.0.0.1", port=args.port, workers=1)
