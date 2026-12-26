import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
import Retailer from './src/models/users/retailer.model.js';
import Transaction from './src/models/transaction.model.js';
import { updateWalletAtomically } from './src/utils/wallet.util.js';

async function run() {
    await mongoose.connect(process.env.MONGO_URI);
    const retailer = await Retailer.findOne({ retailerId: 'A2ZB1004' });
    if (!retailer) {
        console.log("User not found");
        return; 
    }

    const transactionId = 'ADMIN-CREDIT-A2ZB1004-UTILITY-2000-20261209';
    const existing = await Transaction.findOne({ transactionId });
    if (existing) {
        console.log("Credit already applied", transactionId);
        return;
    }

    const transaction = await updateWalletAtomically(retailer._id, 'MAIN', 2000, {
        transactionId,
        userId: retailer._id,
        type: 'WALLET_TOPUP',
        amount: 2000,
        status: 'SUCCESS',
        metadata: {
            walletType: 'MAIN',
            provider: 'ADMIN_MANUAL',
            note: 'Manual Utility Wallet credit',
        },
    });
    const wallet = await mongoose.model('MainWallet').findOne({ userId: retailer._id }).select('balance');
    console.log("Utility wallet credited", {
        retailer: retailer.name,
        retailerId: retailer.retailerId,
        amount: transaction.amount,
        transactionId: transaction.transactionId,
        newBalance: wallet.balance,
    });
}

run().catch((error) => {
    console.error('Utility wallet credit failed:', error.message);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
