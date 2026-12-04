import assert from "node:assert/strict";
import { test } from "node:test";
import { toInAppCheckout } from "../src/mappers/order.mapper.js";
import { orderPaymentRow } from "./helpers/fixtures.js";

const url = "https://checkout.cheche.example/c/key-1";
const row = (overrides: Parameters<typeof orderPaymentRow>[0] = {}) =>
  orderPaymentRow({ status: "INITIATED", checkout_url: url, checkout_expires_at: null, response_object: { data: { checkout_key: "key-1" } }, ...overrides });

test("the in-app checkout carries the attempt's checkout_key, the publishable key and the checkout host", () => {
  const expected = { key: "key-1", publishable_key: "pk_test_abcdef12", base_url: "https://checkout.cheche.example" };
  assert.deepEqual(toInAppCheckout(row(), "pk_test_abcdef12"), expected);
  assert.deepEqual(toInAppCheckout(row({ response_object: { checkout_key: "key-1" } }), "pk_test_abcdef12"), expected);
});

test("no in-app checkout without both keys and a live, unsettled attempt", () => {
  assert.equal(toInAppCheckout(row(), null), null);
  assert.equal(toInAppCheckout(row({ response_object: {} }), "pk_test_abcdef12"), null);
  assert.equal(toInAppCheckout(row({ checkout_url: null }), "pk_test_abcdef12"), null);
  assert.equal(toInAppCheckout(row({ status: "PAID" }), "pk_test_abcdef12"), null);
  assert.equal(toInAppCheckout(row({ checkout_expires_at: new Date(Date.now() - 1000) }), "pk_test_abcdef12"), null);
});
