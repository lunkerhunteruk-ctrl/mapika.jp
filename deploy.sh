#!/bin/bash

# Mapika デプロイスクリプト
# Usage: ./deploy.sh

set -e  # エラーが発生したら終了

echo "🔨 ビルド開始..."
npm run build

echo ""
echo "📤 デプロイ開始..."
rsync -avz --delete -e "ssh -p 10022" dist/ xserver:mapika.jp/public_html/ --exclude=api

echo ""
echo "✅ デプロイ完了！"
echo "🌐 https://mapika.jp/"
