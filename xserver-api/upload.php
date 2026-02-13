<?php
/**
 * Mapika 画像アップロードAPI
 * Xserver用 - images.mapika.jp に設置
 */

// CORS設定
header('Access-Control-Allow-Origin: https://mapika.jp');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Content-Type: application/json; charset=utf-8');

// プリフライトリクエスト対応
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// POSTのみ許可
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

// 認証トークン検証（Firebase IDトークンまたはAPIキー）
$authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
$apiKey = '38d4b22bb540b650ebedda062b7e70f27d9d67180d6d129ab264cd227b54d385';

if ($authHeader !== 'Bearer ' . $apiKey) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

// ファイルチェック
if (!isset($_FILES['file'])) {
    http_response_code(400);
    echo json_encode(['error' => 'No file uploaded']);
    exit;
}

$file = $_FILES['file'];
$category = $_POST['category'] ?? 'misc';
$userId = $_POST['userId'] ?? 'unknown';
$taskId = $_POST['taskId'] ?? null;

// 許可するカテゴリ
$allowedCategories = ['cleaning-before', 'cleaning-after', 'cleaning-issue', 'profile', 'property'];
if (!in_array($category, $allowedCategories)) {
    $category = 'misc';
}

// ファイルタイプ検証
$allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
$finfo = finfo_open(FILEINFO_MIME_TYPE);
$mimeType = finfo_file($finfo, $file['tmp_name']);
finfo_close($finfo);

if (!in_array($mimeType, $allowedTypes)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid file type. Only images allowed.']);
    exit;
}

// ファイルサイズ制限 (10MB)
$maxSize = 10 * 1024 * 1024;
if ($file['size'] > $maxSize) {
    http_response_code(400);
    echo json_encode(['error' => 'File too large. Max 10MB.']);
    exit;
}

// 保存ディレクトリ作成
$baseDir = __DIR__ . '/uploads';
if ($taskId) {
    $uploadDir = "$baseDir/tasks/$taskId/$category";
} else {
    $uploadDir = "$baseDir/users/$userId/$category";
}

if (!is_dir($uploadDir)) {
    mkdir($uploadDir, 0755, true);
}

// ファイル名生成（タイムスタンプ + ランダム）
$extension = pathinfo($file['name'], PATHINFO_EXTENSION) ?: 'jpg';
$filename = time() . '_' . bin2hex(random_bytes(8)) . '.' . $extension;
$filepath = "$uploadDir/$filename";

// ファイル保存
if (!move_uploaded_file($file['tmp_name'], $filepath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Failed to save file']);
    exit;
}

// 公開URL生成
$baseUrl = 'https://images.mapika.jp/uploads';
if ($taskId) {
    $url = "$baseUrl/tasks/$taskId/$category/$filename";
    $path = "tasks/$taskId/$category/$filename";
} else {
    $url = "$baseUrl/users/$userId/$category/$filename";
    $path = "users/$userId/$category/$filename";
}

// 成功レスポンス
echo json_encode([
    'success' => true,
    'url' => $url,
    'path' => $path,
    'filename' => $filename,
    'size' => $file['size'],
    'mimeType' => $mimeType,
]);
