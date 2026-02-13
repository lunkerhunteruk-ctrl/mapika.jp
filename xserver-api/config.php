<?php
/**
 * Mapika 画像API設定ファイル
 *
 * 本番環境では環境変数または別ファイルから読み込むこと
 */

return [
    // APIキー（フロントエンドと共有）
    'api_key' => '38d4b22bb540b650ebedda062b7e70f27d9d67180d6d129ab264cd227b54d385',

    // 許可するオリジン
    'allowed_origins' => [
        'https://mapika.jp',
        'https://www.mapika.jp',
        'https://mapika-96394.web.app', // 開発用
        'http://localhost:5173', // ローカル開発用
    ],

    // アップロード設定
    'max_file_size' => 10 * 1024 * 1024, // 10MB
    'allowed_types' => ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    'allowed_categories' => ['cleaning-before', 'cleaning-after', 'cleaning-issue', 'profile', 'property'],

    // ストレージパス
    'upload_dir' => __DIR__ . '/uploads',
    'base_url' => 'https://images.mapika.jp/uploads',
];
