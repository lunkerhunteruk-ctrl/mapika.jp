<?php
/**
 * Stripe Payment Intent作成 (Authorization Hold)
 * マッチング時に仮売上を作成
 */

require_once __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// Stripe PHP SDK (composer経由でインストール必要、今回は直接API呼び出し)
$stripeSecretKey = defined('STRIPE_SECRET_KEY') ? STRIPE_SECRET_KEY : '';

if (empty($stripeSecretKey)) {
    echo json_encode(['error' => 'Stripe not configured'], JSON_UNESCAPED_UNICODE);
    exit;
}

// POSTデータ取得
$input = json_decode(file_get_contents('php://input'), true);
$amount = isset($input['amount']) ? (int)$input['amount'] : 0;
$taskId = isset($input['taskId']) ? $input['taskId'] : '';
$description = isset($input['description']) ? $input['description'] : '清掃代金';
$platformFeePercent = isset($input['platformFeePercent']) ? (int)$input['platformFeePercent'] : 20;

if ($amount <= 0) {
    echo json_encode(['error' => '金額が不正です'], JSON_UNESCAPED_UNICODE);
    exit;
}

// プラットフォーム手数料を計算
$platformFee = (int)($amount * $platformFeePercent / 100);
$crewAmount = $amount - $platformFee;

// Stripe Payment Intent作成 (Authorization Hold)
$data = [
    'amount' => $amount, // 円単位（Stripeは最小通貨単位を使用するが、JPYは円単位）
    'currency' => 'jpy',
    'capture_method' => 'manual', // 手動キャプチャ（仮売上）
    'description' => $description,
    'metadata' => [
        'task_id' => $taskId,
        'platform_fee' => $platformFee,
        'crew_amount' => $crewAmount,
        'platform_fee_percent' => $platformFeePercent,
    ],
];

$ch = curl_init('https://api.stripe.com/v1/payment_intents');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query($data),
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . $stripeSecretKey,
        'Content-Type: application/x-www-form-urlencoded',
    ],
    CURLOPT_TIMEOUT => 30,
]);

$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($httpCode !== 200) {
    $errorData = json_decode($response, true);
    echo json_encode([
        'error' => 'Stripe API error',
        'details' => $errorData,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$paymentIntent = json_decode($response, true);

echo json_encode([
    'success' => true,
    'payment_intent_id' => $paymentIntent['id'],
    'client_secret' => $paymentIntent['client_secret'],
    'amount' => $amount,
    'platform_fee' => $platformFee,
    'crew_amount' => $crewAmount,
    'status' => $paymentIntent['status'],
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
