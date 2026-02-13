<?php
/**
 * Stripe Payment Cancel (仮売上キャンセル)
 * 検品失敗時やキャンセル時に仮売上を取り消し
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

$stripeSecretKey = defined('STRIPE_SECRET_KEY') ? STRIPE_SECRET_KEY : '';

if (empty($stripeSecretKey)) {
    echo json_encode(['error' => 'Stripe not configured'], JSON_UNESCAPED_UNICODE);
    exit;
}

// POSTデータ取得
$input = json_decode(file_get_contents('php://input'), true);
$paymentIntentId = isset($input['payment_intent_id']) ? $input['payment_intent_id'] : '';
$reason = isset($input['reason']) ? $input['reason'] : '検品不合格';

if (empty($paymentIntentId)) {
    echo json_encode(['error' => 'Payment Intent IDが必要です'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Payment Intentをキャンセル
$data = [
    'cancellation_reason' => 'requested_by_customer',
];

$ch = curl_init("https://api.stripe.com/v1/payment_intents/{$paymentIntentId}/cancel");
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
        'error' => 'Cancel failed',
        'details' => $errorData,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$paymentIntent = json_decode($response, true);

echo json_encode([
    'success' => true,
    'payment_intent_id' => $paymentIntent['id'],
    'status' => $paymentIntent['status'],
    'reason' => $reason,
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
