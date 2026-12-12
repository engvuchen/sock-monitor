"""Run the official Antigravity SDK as a UTF-8 stdin/stdout subprocess."""

import argparse
import asyncio
import os
import sys


async def query(config, prompt: str, timeout: float) -> str:
    from google.antigravity import Agent

    async def run() -> str:
        async with Agent(config) as agent:
            response = await agent.chat(prompt)
            if hasattr(response, "text"):
                return await response.text()
            chunks: list[str] = []
            async for token in response:
                chunks.append(str(token))
            return "".join(chunks)

    return await asyncio.wait_for(run(), timeout=timeout)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--check", action="store_true")
    action.add_argument("--query", action="store_true")
    parser.add_argument("--timeout", type=float, default=120)
    parser.add_argument("--system-instruction", default=os.getenv("SOCK_MONITOR_SYSTEM_INSTRUCTION", ""))
    args = parser.parse_args()

    try:
        from google.antigravity import Agent, CapabilitiesConfig, LocalAgentConfig
    except ImportError as error:
        print(f"无法加载 Antigravity SDK。请用所选 Python 执行 python -m pip install -U google-antigravity。{error}", file=sys.stderr)
        return 2

    try:
        capabilities = CapabilitiesConfig()
        try:
            from google.antigravity import BuiltinTools
            capabilities = CapabilitiesConfig(
                enabled_tools=[BuiltinTools.SEARCH_WEB, BuiltinTools.READ_URL_CONTENT],
                enable_subagents=False,
            )
        except (ImportError, AttributeError, TypeError):
            pass
        config = LocalAgentConfig(
            capabilities=capabilities,
            system_instructions=args.system_instruction or None,
        )
        if args.check:
            Agent(config)
            print("Antigravity SDK 已加载。")
            return 0

        prompt = sys.stdin.read().strip()
        if not prompt:
            parser.error("请通过 stdin 提供调研内容。")
        print(asyncio.run(query(config, prompt, args.timeout)))
        return 0
    except TimeoutError:
        print("Antigravity 调研超时，请检查网络或调高超时。", file=sys.stderr)
        return 3
    except Exception as error:
        print(f"Antigravity SDK 请求失败。请检查 GEMINI_API_KEY 或 Gemini Enterprise 认证与模型配置。{type(error).__name__}: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
