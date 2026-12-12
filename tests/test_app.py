"""Exercise a real browser with isolated storage and controlled model responses."""

import json
import shutil
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


class StaticFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class AppTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[1]
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticFiles, directory=root))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(executable_path=shutil.which("chromium"))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.errors = []
        self.page = self.browser.new_page(locale="zh-CN", timezone_id="Asia/Shanghai")
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.set_default_timeout(3500)
        self.page.goto(self.url)

    def tearDown(self):
        self.page.close()
        self.assertEqual(self.errors, [])

    def click(self, selector):
        self.page.locator(selector).first.click()

    def text_button(self, label):
        self.page.get_by_role("button", name=label, exact=True).first.click()

    def records(self, key):
        return self.page.evaluate("key => JSON.parse(localStorage.getItem('eq.' + key))", key)

    def connect(self):
        self.click('[data-tab="settings"]')
        self.page.fill('#cfg-base', self.url + '/v1')
        self.page.fill('#cfg-key', 'local-test-only')
        self.text_button('保存设置')
        self.text_button('返回情景练习')
        # Keep requests pending until the test releases each result, even after abort.
        self.page.evaluate("""() => {
            window.calls = [];
            window.fetch = (url, options) => new Promise(resolve => {
                calls.push({ url, body: JSON.parse(options.body), signal: options.signal,
                    finish: (content, status) => resolve(new Response(JSON.stringify({
                        choices: [{ message: { content } }]
                    }), {status})) });
            });
        }""")

    def reply(self, value, index=-1, status=200):
        content = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
        self.page.evaluate("([i, text, status]) => calls.at(i).finish(text, status)", [index, content, status])

    def say(self, message):
        self.page.fill("#user-input", message)
        self.click("#send")

    def test_local_practice_and_replay(self):
        self.page.set_viewport_size({"width": 375, "height": 812})
        expect(self.page.locator(".scn-card")).to_have_count(18)
        self.click('[data-id="work-reject"] .card-link')
        self.click('#start')
        self.say('那我尽量看看。')
        expect(self.page.locator('#chat')).to_contain_text('两个小时')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        self.text_button('重练这一句')
        self.say('周六我不能到场，我可以在周五前完成交接。')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        expect(self.page.locator('#feedback-content .pair .soft').first).to_contain_text('尽量看看')
        expect(self.page.locator('#feedback-content .pair .soft').last).to_contain_text('周五前')
        self.text_button('记录现实行动')
        self.page.check('#detail input[type=checkbox]')
        self.text_button('保存行动记录')
        self.page.reload()
        self.click('[data-tab="report"]')
        expect(self.page.locator('#stat-practice')).to_have_text('2')
        expect(self.page.locator('#practice-history')).to_contain_text('已实践')
        self.assertEqual(self.page.evaluate('document.documentElement.scrollWidth'), 375)

    def test_old_data_and_private_diary(self):
        self.page.evaluate("""() => {
            localStorage.setItem('eq.diary', JSON.stringify([{ts: Date.now(), mood:'平静', thought:'旧记录'}]));
            localStorage.setItem('eq.practiceLog', JSON.stringify([{
                ts: Date.now(), scenario:'旧场景', summary:'旧摘要', scores:{empathy:87}
            }]));
        }""")
        self.page.reload()
        self.click('[data-tab="diary"]')
        self.text_button('焦虑')
        self.text_button('低落')
        self.page.locator('#intensities input').first.press('ArrowRight')
        self.page.fill('#diary-trigger', '联系 test@example.com')
        self.text_button('仅保存在本机')
        self.page.reload()
        self.click('[data-tab="diary"]')
        expect(self.page.locator('#diary-list')).to_contain_text('旧记录')
        self.assertEqual(self.records('diary')[0]['emotions'], {'焦虑': 6, '低落': 5})
        self.text_button('转为练习场景')
        self.text_button('隐藏联系方式')
        self.assertNotIn('test@example', self.page.input_value('#story'))
        self.click('[data-tab="report"]')
        self.click('#practice-history summary')
        expect(self.page.locator('#practice-history')).to_contain_text('共情 87')

    def test_late_replies_and_failed_retry(self):
        self.connect()
        self.click('[data-id="work-feedback"] .card-link')
        self.click('#start')
        self.say('旧场景')
        expect(self.page.locator('#send')).to_be_disabled()
        self.click('#btn-quit')
        self.click('[data-id="work-conflict"] .card-link')
        self.click('#start')
        self.assertTrue(self.page.evaluate('calls[0].signal.aborted'))
        self.reply({'replies': [{'text': '迟到的回复', 'state': '平静'}]})
        expect(self.page.locator('#chat')).not_to_contain_text('迟到的回复')
        self.say('我可以帮忙吗？')
        self.reply('', status=429)
        expect(self.page.locator('#user-input')).to_have_value('我可以帮忙吗？')
        expect(self.page.locator('#btn-end')).to_be_disabled()
        self.click('#send')
        self.reply({'replies': [{'text': '可以', 'state': '愿意合作'}]})
        expect(self.page.locator('#chat .user')).to_have_count(1)
        self.assertNotIn('旧场景', self.page.evaluate('JSON.stringify(calls.at(-1).body)'))

    def test_journal_completion_order_and_deletion(self):
        self.connect()
        self.click('[data-tab="diary"]')
        for mood in ['平静', '开心']:
            self.text_button(mood)
            self.text_button('保存并获取 AI 反馈')
        self.assertEqual(len(self.records('diary')), 2)
        self.reply('第二篇的反馈', 1)
        expect(self.page.locator('.diary-entry').first).to_contain_text('第二篇的反馈')
        self.page.get_by_role('button', name='删除日记').last.click()
        self.text_button('确认删除')
        self.reply('第一篇的反馈', 0)
        self.assertEqual([item['feedback'] for item in self.records('diary')], ['第二篇的反馈'])

    def test_generated_scene_group_feedback_validation(self):
        self.connect()
        self.page.fill('#story', '我需要协调一次延期')
        self.click('#generate')
        self.reply({
            'title': '工作协调', 'background': '两次交付延期', 'userRole': '我', 'partner': '同事',
            'other': '主管', 'otherGoal': '确认排期', 'feelings': '不安', 'persona': '<em>着急</em>',
            'skill': 'negotiate', 'goal': '确认新的交付时间', 'difficulty': 2, 'opening': '事情太多了。',
        })
        expect(self.page.locator('#edit-title')).to_have_value('工作协调')
        self.page.fill('#edit-title', '新排期')
        self.click('[data-mode="group"]')
        self.page.check('#save-scene')
        self.click('#start')
        self.say('我来收集数据，你周五交初稿，可以吗？')
        self.reply({'replies': [{'text': '收到', 'state': '平静'}, {'text': '周五见', 'state': '放心'}]})
        expect(self.page.locator('#chat .ai')).to_have_count(3)
        self.click('#btn-end')
        self.text_button('获取 AI 反馈')
        feedback = {
            'summary': '明确分工', 'strategy': '协商', 'better': '周五几点方便？', 'turn': 1,
            'next_step': '确定时间', 'observations': [
                {'level': 4, 'quote': '虚构的原话', 'reason': '主动分工'},
                {'level': None, 'quote': '', 'reason': '没有观察机会'},
            ],
        }
        self.reply(feedback)
        expect(self.page.locator('#feedback-content')).to_contain_text('引用')
        self.assertIsNone(self.records('practiceLog'))
        self.text_button('重新分析')
        feedback['observations'][0]['quote'] = '我来收集数据'
        self.reply(feedback)
        expect(self.page.locator('#feedback-content')).to_contain_text('4 级')
        self.assertEqual(len(self.records('practiceLog')), 1)
        self.page.reload()
        self.text_button('我创建的')
        self.text_button('新排期')
        expect(self.page.locator('#edit-persona')).to_have_value('<em>着急</em>')

    def test_plan_and_role_swap(self):
        self.click('[data-tab="skills"]')
        self.text_button('加入计划')
        self.text_button('加入训练计划')
        self.click('[data-tab="practice"]')
        self.text_button('继续计划')
        self.click('#start')
        self.say('我感到失落，希望有人陪伴。')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        self.click('[data-tab="report"]')
        expect(self.page.locator('#plans')).to_contain_text('1/5')
        expect(self.page.locator('#plans')).to_contain_text('1 天后')
        self.click('[data-tab="practice"]')
        self.click('#btn-restart')
        self.click('[data-id="work-feedback"] .card-link')
        self.click('[data-mode="swap"]')
        self.click('#start')
        expect(self.page.locator('#role-tags')).to_contain_text('你是直属主管')
        self.say('想聊聊你的工作吗？')
        expect(self.page.locator('#chat .theirs')).to_contain_text('员工')

    def test_replay_later_turn_uses_context_only_for_background(self):
        self.click('[data-id="work-feedback"] .card-link')
        self.click('#start')
        self.say('我想谈谈加薪。')
        self.say('请在周五确认。')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        self.text_button('重练这一句')
        expect(self.page.locator('#chat')).to_contain_text('我想谈谈加薪')
        expect(self.page.locator('#btn-end')).to_be_disabled()
        self.say('可以一起确定评审的时间吗？')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        expect(self.page.locator('[aria-label="选择要重练的句子"] option')).to_have_count(1)
        expect(self.page.locator('#feedback-content .pair .soft').first).to_contain_text('请在周五确认')
        self.assertNotIn('comparison', self.records('practiceLog')[-1])
        self.page.check('#feedback-content input[type=checkbox]')
        self.page.reload()
        self.click('[data-tab="report"]')
        self.click('#practice-history summary')
        expect(self.page.locator('#practice-history .pair')).to_contain_text('一起确定评审')

    def test_cancel_generation_and_retry_invalid_scene(self):
        self.connect()
        self.page.fill('#story', '明天想跟老板谈一谈')
        self.click('#generate')
        self.click('#cancel-generate')
        self.click('#generate')
        self.reply('格式错误', 0)
        expect(self.page.locator('#cancel-generate')).to_be_visible()
        self.reply({'difficulty': 99})
        expect(self.page.locator('#create-status')).to_contain_text('难度')
        expect(self.page.locator('#story')).to_have_value('明天想跟老板谈一谈')
        self.click('#manual')
        expect(self.page.locator('#edit-desc')).to_have_value('明天想跟老板谈一谈')

    def test_voice_draft_and_late_transcript(self):
        self.page.add_init_script("""window.SpeechRecognition = class {
            start() { window.capture = this; }
            abort() { this.aborted = true; }
            submit(text) { this.onresult({results:[[{transcript:text}]]}); }
        }""")
        self.page.reload()
        self.click('.card-link')
        self.click('#start')
        self.click('#dictate')
        self.page.evaluate("capture.submit('先确认一下')")
        expect(self.page.locator('#user-input')).to_have_value('先确认一下')
        expect(self.page.locator('#chat .user')).to_have_count(0)
        self.click('#dictate')
        self.click('#btn-quit')
        self.click('[data-id="love-fight"] .card-link')
        self.click('#start')
        self.assertTrue(self.page.evaluate('capture.aborted'))
        self.page.evaluate("capture.submit('上一轮的迟到听写')")
        expect(self.page.locator('#user-input')).to_have_value('')

    def test_weekly_report_and_deletion(self):
        self.connect()
        self.click('[data-tab="diary"]')
        self.text_button('平静')
        self.page.fill('#diary-trigger', '工作有进展')
        self.text_button('仅保存在本机')
        self.click('[data-tab="report"]')
        self.click('#btn-weekly')
        self.assertIn('工作有进展', self.page.evaluate('calls[0].body.messages.at(-1).content'))
        self.reply('## 近况\n**平静** <i>日记摘要</i>')
        expect(self.page.locator('#weekly-report strong')).to_have_text('平静')
        expect(self.page.locator('#weekly-report i')).to_have_count(0)
        self.click('[data-tab="diary"]')
        self.text_button('删除日记')
        self.text_button('确认删除')
        self.click('[data-tab="report"]')
        expect(self.page.locator('#weekly-report')).to_be_hidden()
        expect(self.page.locator('#btn-weekly')).to_be_disabled()

    def test_local_recovery_after_service_failure(self):
        self.connect()
        self.click('.card-link')
        self.click('#start')
        self.say('我想约一次谈话')
        self.reply('', status=503)
        self.text_button('改用本地台词')
        self.click('#send')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        self.assertEqual(self.page.evaluate('calls.length'), 1)
        self.assertFalse(self.records('practiceLog')[0]['ai'])
        self.click('#btn-restart')
        self.click('.card-link')
        self.click('#start')
        self.say('我想约一次谈话')
        self.reply({'replies': [{'text': '可以', 'state': '愿意合作'}]})
        self.click('#btn-end')
        self.text_button('获取 AI 反馈')
        self.reply('未完成的反馈')
        self.text_button('改看本地提示')
        expect(self.page.locator('#feedback-content')).to_contain_text('本地练习提示')
        self.assertEqual(len(self.records('practiceLog')), 2)

    def test_all_review_intervals_and_transfer(self):
        self.page.clock.install()
        self.click('[data-tab="skills"]')
        self.text_button('加入计划')
        self.text_button('加入训练计划')
        self.click('[data-tab="practice"]')
        for index, wait in enumerate([0, 1, 2, 4, 7]):
            if wait:
                self.page.clock.fast_forward(wait * 86400000)
                self.page.reload()
            self.text_button('继续计划')
            expect(self.page.locator('#edit-skill')).to_have_value('notice')
            if index in [2, 4]:
                expect(self.page.locator('#edit-title')).to_have_value('和拖延的同事沟通')
            else:
                expect(self.page.locator('#edit-title')).to_have_value('表达没被满足的需求')
            self.click('#start')
            self.say('我有些担心，我希望能得到回复。')
            self.click('#btn-end')
            self.text_button('查看本地提示')
            self.click('#btn-restart')
            expect(self.page.locator('#due')).to_be_hidden()
        self.click('[data-tab="report"]')
        expect(self.page.locator('#plans')).to_contain_text('5/5')
        expect(self.page.locator('#plans')).to_contain_text('全部练习已完成')
        self.page.select_option('#period', '7')
        expect(self.page.locator('#trend .legend')).to_contain_text('练习 1 次')
        self.page.select_option('#period', '365')
        expect(self.page.locator('#trend .legend')).to_contain_text('练习 5 次')

    def test_manual_privacy_and_bookmark(self):
        self.page.fill('#story', '我想拒绝一项额外工作')
        self.click('#manual')
        self.page.fill('#edit-title', '我的练习')
        self.page.fill('#edit-persona', '<i>同事</i>')
        self.page.fill('#edit-opening', '<b>能不能帮帮忙？</b>')
        self.page.check('#save-scene')
        self.click('#start')
        expect(self.page.locator('#chat .msg')).to_have_text('<b>能不能帮帮忙？</b>')
        expect(self.page.locator('#chat b')).to_have_count(0)
        self.click('#btn-quit')
        self.text_button('收藏我的练习')
        self.page.reload()
        self.text_button('我的收藏')
        expect(self.page.locator('.scn-card')).to_have_count(1)
        self.text_button('删除我的练习')
        self.text_button('确认删除')
        self.assertEqual(self.records('favorites'), [])
        self.assertEqual(self.records('scenes'), [])

    def test_settings_credentials_scope(self):
        self.connect()
        self.assertFalse(self.records('cfg')['key'])
        self.click('[data-tab="settings"]')
        self.page.fill('#cfg-base', 'https://another.example/v1')
        self.click('#test-model')
        expect(self.page.locator('#cfg-saved')).to_contain_text('重新填写')
        self.assertEqual(self.page.evaluate('calls.length'), 0)

    def test_local_draft_and_return_from_settings(self):
        original = '同事连续两次延期，我今天想跟他重新商量交付时间。'
        self.page.fill('#story', original)
        self.click('#generate')
        expect(self.page.locator('#edit-desc')).to_have_value(original)
        expect(self.page.locator('#edit-skill')).to_have_value('negotiate')
        expect(self.page.locator('#edit-partner')).to_have_value('协作同事')
        expect(self.page.locator('#use-model')).to_be_disabled()
        self.click('#draft-info button')
        self.page.fill('#cfg-base', self.url + '/v1')
        self.page.fill('#cfg-key', 'test-only')
        self.text_button('保存设置')
        self.click('#back-to-task')
        expect(self.page.locator('#edit-desc')).to_have_value(original)
        expect(self.page.locator('#use-model')).to_be_checked()
        expect(self.page.locator('#draft-info')).to_contain_text('用原文生成')

    def test_diary_quota_failure_keeps_input(self):
        self.click('[data-tab="diary"]')
        self.text_button('开心')
        self.page.fill('#diary-trigger', '应保留的草稿')
        self.page.evaluate("""() => {
            Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
        }""")
        self.text_button('保存并获取 AI 反馈')
        expect(self.page.locator('#diary-trigger')).to_have_value('应保留的草稿')
        expect(self.page.locator('#diary-feedback')).to_contain_text('保存失败')
        self.assertIsNone(self.records('diary'))

    def test_plan_recommendation_respects_privacy_and_edits(self):
        self.connect()
        self.click('[data-tab="diary"]')
        self.text_button('低落')
        self.page.fill('#diary-trigger', '只留在日记里的事情')
        self.text_button('仅保存在本机')
        self.click('[data-tab="practice"]')
        self.click('.card-link')
        self.page.uncheck('#use-model')
        self.click('#start')
        self.say('我希望下周能评估薪资')
        self.click('#btn-end')
        self.text_button('查看本地提示')
        self.click('[data-tab="report"]')
        self.page.uncheck('#weekly-diary')
        self.click('#suggest-plan')
        self.assertNotIn('只留在日记', self.page.evaluate('JSON.stringify(calls[0].body)'))
        self.reply({
            'skill': 'request', 'goal': '表达具体的请求', 'reason': '想和主管确认评估时间',
            'tasks': ['说明诉求', '复述需求', '提出新请求', '回应异议', '确认时间'],
        })
        self.text_button('查看并编辑计划')
        self.assertIsNone(self.records('plans'))
        self.page.locator('#detail textarea').nth(1).fill('说明工资调整诉求')
        self.text_button('加入训练计划')
        self.page.reload()
        self.text_button('继续计划')
        expect(self.page.locator('#edit-goal')).to_have_value('说明工资调整诉求')


if __name__ == "__main__":
    unittest.main()
