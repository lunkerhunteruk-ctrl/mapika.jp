<?php
/**
 * Mapika 画像削除API
 * Xserver用 - images.mapika.jp に設置
 */

// CORS設定
header('Access-Control-Allow-Origin: https://mapika.jp');
header('Access-Control-Allow-Methods: POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Content-Type: application/json; charset=utf-8');

// プリフライトリクエスト対応
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// POST/DELETEのみ許可
if (!in_array($_SERVER['REQUEST_METHOD'], ['POST', 'DELETE'])) {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

// 認証トークン検証
$authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
$apiKey = '38d4b22bb540b650ebedda062b7e70f27d9d67180d6d129ab264cd227b54d385';

if ($authHeader !== 'Bearer ' . $apiKey) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

// パス取得
$input = json_decode(file_get_contents('php://input'), true);
$path = $input['path'] ?? '';

if (empty($path)) {
    http_response_code(400);
    echo json_encode(['error' => 'Path is required']);
    exit;
}

// パス検証（ディレクトリトラバーサル防止）
$path = str_replace('..', '', $path);
$path = ltrim($path, '/');

// 許可するパスパターン
if (!preg_match('/^(tasks|users)\/[\w-]+\/[\w-]+\/[\w.-]+$/', $path)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid path']);
    exit;
}

$filepath = __DIR__ . '/uploads/' . $path;

if (!file_exists($filepath)) {
    http_response_code(404);
    echo json_encode(['error' => 'File not found']);
    exit;
}

// ファイル削除
if (!unlink($filepath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Failed to delete file']);
    exit;
}

echo json_encode([
    'success' => true,
    'deleted' => $path,
]);
