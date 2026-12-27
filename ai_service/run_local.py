"""Run the local API for as long as the backend launcher owns its stdin pipe."""
import os
import sys
from threading import Thread

import uvicorn
from app.main import app


def main():
    server = uvicorn.Server(uvicorn.Config(
        app, host="127.0.0.1", port=int(sys.argv[1])
    ))

    def watch_launcher():
        os.read(sys.stdin.fileno(), 1)
        server.should_exit = True

    Thread(target=watch_launcher, daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
