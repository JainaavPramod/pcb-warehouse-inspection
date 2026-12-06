"""Web3.py client for the two-stage InspectionProvenance Solidity smart contract."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import requests
from web3 import Web3
from web3.exceptions import ContractLogicError, Web3Exception

from src.blockchain.hashing import (
    build_evidence_metadata,
    compute_canonical_evidence_hash,
    compute_decision_hash,
    compute_evidence_hash_components,
    ensure_bytes32_hex,
)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DEPLOYMENT_PATH = PROJECT_ROOT / "configs" / "blockchain_deployment.json"
DEFAULT_RPC_URL = "http://127.0.0.1:8545"


def hex_to_bytes32(hex_str: str) -> bytes:
    """Convert a 0x-prefixed 64-char hex string into 32 raw bytes for Solidity bytes32."""
    normalized = ensure_bytes32_hex(hex_str)
    return bytes.fromhex(normalized[2:])


def bytes32_to_hex(raw_bytes: bytes) -> str:
    """Convert Solidity bytes32 output into a lowercase 0x-prefixed hex string."""
    return "0x" + bytes(raw_bytes).hex()


@dataclass(frozen=True)
class BlockchainTxResult:
    """Outcome of a Stage-1 or Stage-2 smart contract transaction."""

    confirmed: bool
    status: str  # "CONFIRMED" | "OFFLINE_SKIPPED" | "FAILED"
    tx_hash: str | None = None
    block_number: int | None = None
    contract_address: str | None = None
    error_message: str | None = None


class InspectionBlockchainClient:
    """Wrapper around InspectionProvenance on a local Hardhat / EVM JSON-RPC node."""

    def __init__(
        self,
        deployment_path: Path | None = None,
        rpc_url: str | None = None,
        private_key: str | None = None,
        request_timeout: float = 3.0,
    ) -> None:
        self.deployment_path = deployment_path or Path(
            os.getenv("BLOCKCHAIN_DEPLOYMENT_PATH", str(DEFAULT_DEPLOYMENT_PATH))
        )
        self._rpc_url_override = rpc_url or os.getenv("BLOCKCHAIN_RPC_URL")
        self._private_key = private_key or os.getenv("BLOCKCHAIN_PRIVATE_KEY")
        self.request_timeout = request_timeout

    def load_deployment(self) -> dict[str, Any] | None:
        """Load contract address and ABI written by Hardhat deploy.js."""
        if not self.deployment_path.exists():
            return None
        try:
            payload = json.loads(self.deployment_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        if not payload.get("address") or not payload.get("abi"):
            return None
        return payload

    def get_rpc_url(self, deployment: dict[str, Any] | None = None) -> str:
        """Resolve RPC URL from override/env, deployment config, or localhost default."""
        if self._rpc_url_override:
            return self._rpc_url_override
        if deployment and deployment.get("rpcUrl"):
            return str(deployment["rpcUrl"])
        return DEFAULT_RPC_URL

    def _connect(self) -> tuple[Web3 | None, Any | None, dict[str, Any] | None, str | None]:
        """
        Attempt to connect to the RPC node and verify contract bytecode exists at the address.
        Returns (w3, contract, deployment, error_reason).
        """
        deployment = self.load_deployment()
        if deployment is None:
            return None, None, None, f"Deployment file not found at {self.deployment_path}"

        rpc_url = self.get_rpc_url(deployment)
        parsed_host = (urlparse(rpc_url).hostname or "").lower()
        provider_kwargs: dict[str, Any] = {"request_kwargs": {"timeout": self.request_timeout}}
        if parsed_host in {"127.0.0.1", "localhost", "::1", "0.0.0.0"}:
            session = requests.Session()
            session.trust_env = False
            provider_kwargs["session"] = session
        w3 = Web3(Web3.HTTPProvider(rpc_url, **provider_kwargs))

        try:
            if not w3.is_connected():
                return w3, None, deployment, f"Blockchain node unreachable at {rpc_url}"
            checksum_addr = Web3.to_checksum_address(deployment["address"])
            bytecode = w3.eth.get_code(checksum_addr)
            if not bytecode or bytecode == b"":
                return (
                    w3,
                    None,
                    deployment,
                    f"No contract deployed at {checksum_addr} on {rpc_url}",
                )
            contract = w3.eth.contract(address=checksum_addr, abi=deployment["abi"])
            return w3, contract, deployment, None
        except Exception as exc:
            return w3, None, deployment, f"Blockchain connection error: {exc}"

    def _send_tx(self, w3: Web3, contract_fn: Any, contract_address: str) -> BlockchainTxResult:
        """Execute a state-changing contract call using private key or local Hardhat account[0]."""
        try:
            if self._private_key:
                account = w3.eth.account.from_key(self._private_key)
                nonce = w3.eth.get_transaction_count(account.address)
                tx = contract_fn.build_transaction(
                    {
                        "from": account.address,
                        "nonce": nonce,
                        "chainId": w3.eth.chain_id,
                    }
                )
                signed = w3.eth.account.sign_transaction(tx, private_key=self._private_key)
                tx_hash_bytes = w3.eth.send_raw_transaction(signed.raw_transaction)
            else:
                accounts = w3.eth.accounts
                if not accounts:
                    return BlockchainTxResult(
                        confirmed=False,
                        status="FAILED",
                        contract_address=contract_address,
                        error_message="No unlocked Ethereum accounts available on RPC node",
                    )
                tx_hash_bytes = contract_fn.transact({"from": accounts[0]})

            receipt = w3.eth.wait_for_transaction_receipt(tx_hash_bytes, timeout=15)
            tx_hex = tx_hash_bytes.hex()
            if not tx_hex.startswith("0x"):
                tx_hex = "0x" + tx_hex

            if getattr(receipt, "status", 1) == 0:
                return BlockchainTxResult(
                    confirmed=False,
                    status="FAILED",
                    tx_hash=tx_hex,
                    block_number=int(receipt.blockNumber),
                    contract_address=contract_address,
                    error_message="Transaction reverted on-chain",
                )

            return BlockchainTxResult(
                confirmed=True,
                status="CONFIRMED",
                tx_hash=tx_hex,
                block_number=int(receipt.blockNumber),
                contract_address=contract_address,
            )
        except (ContractLogicError, Web3Exception, ValueError, OSError) as exc:
            return BlockchainTxResult(
                confirmed=False,
                status="FAILED",
                contract_address=contract_address,
                error_message=str(exc),
            )

    def register_inspection(
        self,
        *,
        inspection_id: str,
        shipment_id: str,
        product_id: str,
        model_version: str,
        policy_version: str,
        ai_recommendation: str,
        evidence_hash: str,
    ) -> BlockchainTxResult:
        """Stage 1: Anchor CNN inference output and evidence hash on-chain."""
        w3, contract, deployment, err = self._connect()
        if err or w3 is None or contract is None:
            return BlockchainTxResult(
                confirmed=False,
                status="OFFLINE_SKIPPED",
                contract_address=deployment.get("address") if deployment else None,
                error_message=err,
            )

        fn = contract.functions.registerInspection(
            str(inspection_id),
            str(shipment_id),
            str(product_id),
            str(model_version),
            str(policy_version),
            str(ai_recommendation),
            hex_to_bytes32(evidence_hash),
        )
        return self._send_tx(w3, fn, contract.address)

    def record_final_decision(
        self,
        *,
        inspection_id: str,
        final_decision: str,
        inspector_id: str,
        decision_hash: str,
    ) -> BlockchainTxResult:
        """Stage 2: Anchor final human review decision onto the existing on-chain inspection."""
        w3, contract, deployment, err = self._connect()
        if err or w3 is None or contract is None:
            return BlockchainTxResult(
                confirmed=False,
                status="OFFLINE_SKIPPED",
                contract_address=deployment.get("address") if deployment else None,
                error_message=err,
            )

        fn = contract.functions.recordFinalDecision(
            str(inspection_id),
            str(final_decision),
            str(inspector_id),
            hex_to_bytes32(decision_hash),
        )
        return self._send_tx(w3, fn, contract.address)

    def get_inspection(self, inspection_id: str) -> dict[str, Any] | None:
        """Fetch full on-chain provenance struct for `inspection_id`, or None if unavailable."""
        _w3, contract, _deployment, err = self._connect()
        if err or contract is None:
            return None
        try:
            rec = contract.functions.getInspection(str(inspection_id)).call()
        except Exception:
            return None

        return {
            "inspection_id": rec[0],
            "shipment_id": rec[1],
            "product_id": rec[2],
            "model_version": rec[3],
            "policy_version": rec[4],
            "ai_recommendation": rec[5],
            "evidence_hash": bytes32_to_hex(rec[6]),
            "registered_at": int(rec[7]),
            "final_decision": rec[8],
            "inspector_id": rec[9],
            "decision_hash": bytes32_to_hex(rec[10]),
            "decided_at": int(rec[11]),
            "exists": bool(rec[12]),
            "finalized": bool(rec[13]),
        }

    def verify_evidence_hash(self, inspection_id: str, candidate_hash: str) -> dict[str, Any]:
        """Check whether `candidate_hash` matches the immutable on-chain evidence hash."""
        _w3, contract, deployment, err = self._connect()
        if err or contract is None:
            return {
                "blockchain_connected": False,
                "contract_address": deployment.get("address") if deployment else None,
                "on_chain_verified": None,
                "on_chain_record": None,
                "error": err,
            }

        try:
            matches = bool(
                contract.functions.verifyEvidenceHash(
                    str(inspection_id),
                    hex_to_bytes32(candidate_hash),
                ).call()
            )
            on_chain_record = self.get_inspection(inspection_id)
            return {
                "blockchain_connected": True,
                "contract_address": contract.address,
                "on_chain_verified": matches,
                "on_chain_record": on_chain_record,
                "error": None,
            }
        except Exception as exc:
            return {
                "blockchain_connected": True,
                "contract_address": contract.address,
                "on_chain_verified": False,
                "on_chain_record": None,
                "error": str(exc),
            }

    def health_status(self) -> dict[str, Any]:
        """Return diagnostic connection and deployment status for /api/health."""
        deployment = self.load_deployment()
        rpc_url = self.get_rpc_url(deployment)
        w3, contract, _dep, err = self._connect()
        node_connected = bool(w3 is not None and w3.is_connected()) if err is None or "No contract" in (err or "") else False
        if w3 is not None and not node_connected:
            try:
                node_connected = bool(w3.is_connected())
            except Exception:
                node_connected = False

        status: dict[str, Any] = {
            "deployment_loaded": deployment is not None,
            "rpc_url": rpc_url,
            "contract_address": deployment.get("address") if deployment else None,
            "node_connected": node_connected,
            "contract_deployed": contract is not None,
            "chain_id": None,
            "block_number": None,
            "total_on_chain_inspections": None,
            "error": err,
        }
        if w3 is not None and node_connected:
            try:
                status["chain_id"] = int(w3.eth.chain_id)
                status["block_number"] = int(w3.eth.block_number)
            except Exception:
                pass
        if contract is not None:
            try:
                status["total_on_chain_inspections"] = int(
                    contract.functions.totalInspections().call()
                )
            except Exception:
                pass
        return status


blockchain_client = InspectionBlockchainClient()

__all__ = [
    "BlockchainTxResult",
    "InspectionBlockchainClient",
    "blockchain_client",
    "build_evidence_metadata",
    "bytes32_to_hex",
    "compute_canonical_evidence_hash",
    "compute_decision_hash",
    "compute_evidence_hash_components",
    "hex_to_bytes32",
]
