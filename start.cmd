@echo off
rem Starts the GSP Novi Sad trip planner and opens it in the browser.
cd /d "%~dp0"
start "" http://127.0.0.1:8766
py -3 server.py
