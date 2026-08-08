#!/bin/sh
# 启动本地 PWA 服务器（手机 Safari 访问 http://localhost:8000）
cd /var/minis/workspace/pdf-reader-pwa
python3 -m http.server 8000 --bind 0.0.0.0
