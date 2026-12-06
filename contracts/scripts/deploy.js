const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const networkInfo = await hre.ethers.provider.getNetwork();

  console.log(`Deploying InspectionProvenance with account: ${deployer.address}`);
  console.log(`Target network: ${hre.network.name} (chainId=${networkInfo.chainId})`);

  const InspectionProvenance = await hre.ethers.getContractFactory("InspectionProvenance");
  const contract = await InspectionProvenance.deploy();
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  const deployTx = contract.deploymentTransaction();
  const artifact = await hre.artifacts.readArtifact("InspectionProvenance");

  const rpcUrl =
    (hre.network.config && hre.network.config.url) || "http://127.0.0.1:8545";

  const deploymentPayload = {
    contractName: "InspectionProvenance",
    address: contractAddress,
    deployer: deployer.address,
    txHash: deployTx ? deployTx.hash : null,
    network: hre.network.name,
    rpcUrl,
    chainId: Number(networkInfo.chainId),
    deployedAt: new Date().toISOString(),
    abi: artifact.abi,
  };

  const outPath = path.resolve(__dirname, "../../configs/blockchain_deployment.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(deploymentPayload, null, 2) + "\n", "utf8");

  console.log(`InspectionProvenance deployed to: ${contractAddress}`);
  console.log(`Wrote deployment config to: ${outPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
