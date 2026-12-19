import unittest
from unittest.mock import patch
import assistant

class AssistantTests(unittest.TestCase):
    def setUp(self):
        self.demo = {"mode":"local","model":"demo","brief":{"request":"aurora"}}
        self.example = '{"actions":[{"effect":"Aurora"}]}'

    @patch("assistant.request")
    def test_local_only(self, send):
        send.side_effect = [{"model_info":{"architecture":"demo"}},{"message":{"content":self.example}}]
        result = assistant.propose(self.demo)
        self.assertEqual(result["actions"][0]["effect"],"Aurora")
        self.assertEqual([c.args[:2] for c in send.call_args_list],
                         [("local","/api/show"),("local","/api/chat")])

    @patch("assistant.request")
    def test_remote_rejected(self, send):
        send.return_value = {"remote_host":"example.invalid"}
        with self.assertRaises(ValueError):
            assistant.propose(self.demo)
        self.assertEqual(send.call_count,1)

    @patch("assistant.request")
    def test_cloud(self, send):
        demo = dict(self.demo,mode="cloud")
        with self.assertRaises(ValueError):
            assistant.propose(demo)
        send.assert_not_called()
        send.return_value = {"choices":[{"message":{"content":self.example}}]}
        assistant.propose(dict(demo,key="fake-unit-test"))
        self.assertFalse(send.call_args.args[2]["store"])
        self.assertNotIn("fake-unit-test",str(send.call_args.args[2]))

    @patch("assistant.request")
    def test_bad_response(self, send):
        send.return_value = {"choices":[{"message":{"content":"bad"}}]}
        with self.assertRaises(ValueError):
            assistant.propose(dict(self.demo, mode="cloud", key="fake-unit-test"))
