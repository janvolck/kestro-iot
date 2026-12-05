#!/bin/bash

# DEV system preparation
sudo apt install -y python3-dev python3-pip python3-venv curl git

# Git environment
git config --global init.defaultBranch development
git config --global user.email "janvolck@gmail.com"
git config --global user.name "Jan Volckaert"

# Python environment
if [ ! -x venv/bin/python ]; then
  python3 -m venv venv
fi

venv/bin/python -m ensurepip --upgrade
venv/bin/python -m pip install --upgrade pip setuptools
venv/bin/python -m pip install pigpio
venv/bin/python -m pip install Pillow netifaces
venv/bin/python -m pip install flask flask-jsonpify flask-sqlalchemy flask-restful

# Node.js environment
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
. $HOME/.profile

nvm install 22.12.0
npm install -g @angular/cli
