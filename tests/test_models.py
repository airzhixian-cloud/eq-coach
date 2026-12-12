"""Model endpoint selection and provider errors through the real settings and practice UI."""

import json
import re
import shutil
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


OFFICIAL = "https://api.openai.com/v1"
ASTRA = "gpt-6.3-astra"
TEST_KEY = "sk-local-fixture-only"
CHAT = "/chat/completions"
RESPONSES = "/responses"


class StaticFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class ModelConnectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[1]
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticFiles, directory=root))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)
        cls.site = f"http://127.0.0.1:{cls.server.server_port}"
        driver = sync_playwright().start()
        cls.addClassCleanup(driver.stop)
        cls.browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.errors = []
        self.page = self.browser.new_page(locale="zh-CN")
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.on("request", lambda request: self.errors.append("Unexpected non-local request")
                     if not request.url.startswith(self.site + "/") else None)
        self.page.route("**/*", lambda route: route.continue_()
                        if route.request.url.startswith(self.site + "/") else route.abort())
        self.page.add_init_script("""
            window.modelCalls = [];
            window.fetch = (url, {method, signal, body}) => new Promise(resolve => {
                modelCalls.push({url, method, signal, body: JSON.parse(body),
                    finish(status, value) {
                        resolve(new Response(JSON.stringify(value), {status,
                            headers: {'Content-Type': 'application/json'}}));
                    }});
            });
        """)
        self.page.set_default_timeout(3500)
        self.page.goto(self.site)
        self.open_settings()
        self.page.fill("#cfg-key", TEST_KEY)
        self.status = self.page.locator("#cfg-saved")

    def tearDown(self):
        self.page.close()
        self.assertEqual(self.errors, [])

    def open_settings(self):
        self.page.locator('[data-tab="settings"]').first.click()

    def start_test(self, model=None):
        if model:
            self.page.fill("#cfg-model", model)
        self.page.click("#test-model")

    def call(self, index, path, base=OFFICIAL):
        self.page.wait_for_function("n => modelCalls.length > n", arg=index)
        call = self.page.evaluate("i => {const {url, method, body} = modelCalls[i]; return {url, method, body}}", index)
        self.assertEqual(call["url"], base + path)
        self.assertEqual(call["method"], "POST")
        return call["body"]

    def finish(self, index, status, data):
        self.page.evaluate("([i, status, data]) => modelCalls[i].finish(status, data)", [index, status, data])

    def provider_error(self, index, status, message, code=None, param=None):
        self.finish(index, status, {"error": {"type": "invalid_request_error", "code": code,
                                              "param": param, "message": message}})

    def endpoint_error(self, index):
        self.provider_error(index, 400, "This model is not supported in the v1/chat/completions endpoint. "
                            "Please use the v1/responses endpoint instead.")

    def reply_responses(self, index, value):
        self.finish(index, 200, {"output": [
            {"type": "reasoning", "summary": []},
            {"type": "message", "role": "assistant", "content": [
                {"type": "output_text", "text": json.dumps(value, ensure_ascii=False)}
            ]},
        ]})

    def test_astra_fallback_reused_in_role_practice(self):
        expect(self.page.locator("#cfg-endpoint")).to_have_value("auto")
        self.start_test(ASTRA)
        first = self.call(0, CHAT)
        self.assertEqual(first["model"], ASTRA)
        self.assertNotIn("temperature", first)
        self.assertNotIn("response_format", first)
        self.endpoint_error(0)

        retry = self.call(1, RESPONSES)
        self.assertEqual(retry["model"], ASTRA)
        self.assertIs(retry["store"], False)
        self.assertNotIn("messages", retry)
        self.assertIn("ok", json.dumps(retry["input"]))
        self.reply_responses(1, {"ok": True})
        expect(self.status).to_contain_text("成功")
        expect(self.page.locator("#cfg-diagnostic")).to_contain_text("Responses")

        self.page.get_by_role("button", name="保存设置", exact=True).click()
        self.page.get_by_role("button", name="返回情景练习", exact=True).click()
        self.page.locator(".card-link").first.click()
        self.page.click("#start")
        self.page.fill("#user-input", "下周方便一起讨论吗？")
        self.page.click("#send")
        turn = self.call(2, RESPONSES)
        self.assertIs(turn["store"], False)
        self.assertIn("下周方便一起讨论吗", json.dumps(turn["input"], ensure_ascii=False))
        self.reply_responses(2, {"replies": [{"text": "周二上午可以。", "state": "愿意合作"}]})
        expect(self.page.locator("#chat")).to_contain_text("周二上午可以。")

    def test_manual_protocol_persists_and_disables_fallback(self):
        self.page.select_option("#cfg-endpoint", "chat")
        self.page.fill("#cfg-model", ASTRA)
        self.page.get_by_role("button", name="保存设置", exact=True).click()
        self.page.reload()
        self.open_settings()
        expect(self.page.locator("#cfg-endpoint")).to_have_value("chat")
        self.page.fill("#cfg-key", TEST_KEY)
        self.start_test()
        self.call(0, CHAT)
        self.endpoint_error(0)
        expect(self.status).to_have_class(re.compile("error"))
        self.assertEqual(self.page.evaluate("modelCalls.length"), 1)
        self.page.select_option("#cfg-endpoint", "responses")
        self.start_test()
        self.call(1, RESPONSES)
        self.reply_responses(1, {"ok": True})
        expect(self.status).to_contain_text("成功")

    def test_responses_only_notice_and_completion_status(self):
        self.start_test(ASTRA)
        self.call(0, CHAT)
        self.provider_error(0, 400, "This model is only supported in the Responses API.")
        self.call(1, RESPONSES)
        self.finish(1, 200, {"status": "completed", "output_text": '{"ok":true}'})
        expect(self.status).to_contain_text("成功")
        self.start_test()
        self.call(2, RESPONSES)
        self.finish(2, 200, {"status": "incomplete", "output_text": '{"ok":true}'})
        expect(self.status).to_have_class(re.compile("error"))
        expect(self.status).to_contain_text("未完成")
        self.assertEqual(self.page.evaluate("modelCalls.length"), 3)

    def test_custom_gateway_does_not_automatically_switch_protocol(self):
        self.page.fill("#cfg-base", self.site + "/gateway/v1")
        self.start_test(ASTRA)
        self.call(0, CHAT, base=self.site + "/gateway/v1")
        self.endpoint_error(0)
        expect(self.status).to_have_class(re.compile("error"))
        self.assertEqual(self.page.evaluate("modelCalls.length"), 1)

    def test_chat_retries_only_the_unsupported_option(self):
        for index, rejected in enumerate(["temperature", "response_format"]):
            with self.subTest(option=rejected):
                self.start_test("custom-chat-" + str(index))
                first = self.call(2 * index, CHAT)
                self.assertIn(rejected, first)
                self.provider_error(2 * index, 400, f"Unsupported parameter: '{rejected}'.",
                                    "unsupported_parameter", rejected)
                retry = self.call(2 * index + 1, CHAT)
                self.assertEqual(retry, {k: v for k, v in first.items() if k != rejected})
                self.finish(2 * index + 1, 200, {"choices": [{"message": {"content": '{"ok":true}'}}]})
                expect(self.status).to_contain_text("成功")

    def test_unrelated_errors_are_private_and_do_not_retry(self):
        failures = [(400, "bad_request"), (400, "invalid_api_key"), (401, "invalid_api_key"),
                    (404, "model_not_found"), (400, "permission_denied")]
        for index, (status, code) in enumerate(failures):
            with self.subTest(status=status, code=code):
                self.start_test(ASTRA)
                body = self.call(index, CHAT)
                echoed_prompt = body["messages"][-1]["content"]
                message = "private upstream text " + TEST_KEY + " " + echoed_prompt
                if code == "permission_denied":
                    message += " This project lacks permission to use /responses."
                self.provider_error(index, status, message, code)
                expect(self.status).to_have_class(re.compile("error"))
                self.assertEqual(self.page.evaluate("modelCalls.length"), index + 1)
                text = self.status.inner_text()
                self.assertIn(str(status), text)
                diagnostic = self.page.locator("#cfg-diagnostic").text_content()
                for private in ["private upstream text", TEST_KEY, echoed_prompt]:
                    self.assertNotIn(private, text + diagnostic)
                if code == "model_not_found":
                    self.assertIn("模型", text)
                elif code == "invalid_api_key":
                    self.assertIn("API Key", text)
                elif code == "permission_denied":
                    self.assertIn("权限", text)

    def test_edit_cancels_pending_probe_and_ignores_late_response(self):
        self.start_test(ASTRA)
        self.call(0, CHAT)
        expect(self.page.locator("#test-model")).to_be_disabled()
        self.page.fill("#cfg-model", "new-model")
        self.assertTrue(self.page.evaluate("modelCalls[0].signal.aborted"))
        self.endpoint_error(0)
        self.start_test()
        body = self.call(1, CHAT)
        self.assertEqual(body["model"], "new-model")
        self.finish(1, 200, {"choices": [{"message": {"content": '{"ok":true}'}}]})
        expect(self.status).to_contain_text("成功")
        self.assertEqual(self.page.evaluate("modelCalls.length"), 2)


if __name__ == "__main__":
    unittest.main()
