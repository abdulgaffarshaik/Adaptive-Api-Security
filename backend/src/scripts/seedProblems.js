import "dotenv/config";
import { connectDB, getConnection } from "../config/db.js";

const PROBLEMS = [
  {
    slug: "two-sum",
    title: "Two Sum",
    difficulty: "EASY",
    category: "ARRAYS",
    description:
      "Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.",
    starterCode:
      "function twoSum(nums, target) {\n  // Return [i, j] where nums[i] + nums[j] === target\n  \n}",
    testCases: [
      { input: [[2, 7, 11, 15], 9], expected: [0, 1] },
      { input: [[3, 2, 4], 6], expected: [1, 2] },
      { input: [[3, 3], 6], expected: [0, 1] },
    ],
  },
  {
    slug: "valid-palindrome",
    title: "Valid Palindrome",
    difficulty: "EASY",
    category: "STRINGS",
    description:
      "Given a string s, return true if it is a palindrome after converting all uppercase letters to lowercase and removing all non-alphanumeric characters, or false otherwise.",
    starterCode:
      "function isPalindrome(s) {\n  // Return true or false\n  \n}",
    testCases: [
      { input: ["A man, a plan, a canal: Panama"], expected: true },
      { input: ["race a car"], expected: false },
      { input: [" "], expected: true },
    ],
  },
  {
    slug: "best-time-to-buy-and-sell-stock",
    title: "Best Time to Buy and Sell Stock",
    difficulty: "EASY",
    category: "ARRAYS",
    description:
      "Given an array prices where prices[i] is the price of a stock on the ith day, return the maximum profit you can achieve from one buy and one sell transaction.",
    starterCode:
      "function maxProfit(prices) {\n  // Return maximum profit integer\n  \n}",
    testCases: [
      { input: [[7, 1, 5, 3, 6, 4]], expected: 5 },
      { input: [[7, 6, 4, 3, 1]], expected: 0 },
      { input: [[2, 4, 1]], expected: 2 },
    ],
  },
  {
    slug: "valid-parentheses",
    title: "Valid Parentheses",
    difficulty: "EASY",
    category: "STACK",
    description:
      "Given a string s containing just the characters '(', ')', '{', '}', '[' and ']', determine if the input string is valid.",
    starterCode:
      "function isValid(s) {\n  // Return true if brackets close in valid order\n  \n}",
    testCases: [
      { input: ["()"], expected: true },
      { input: ["()[]{}"], expected: true },
      { input: ["(]"], expected: false },
      { input: ["([)]"], expected: false },
    ],
  },
  {
    slug: "maximum-subarray",
    title: "Maximum Subarray",
    difficulty: "MEDIUM",
    category: "DYNAMIC PROGRAMMING",
    description:
      "Given an integer array nums, find the contiguous subarray with the largest sum, and return its sum.",
    starterCode:
      "function maxSubArray(nums) {\n  // Kadane's algorithm: return largest subarray sum\n  \n}",
    testCases: [
      { input: [[-2, 1, -3, 4, -1, 2, 1, -5, 4]], expected: 6 },
      { input: [[1]], expected: 1 },
      { input: [[5, 4, -1, 7, 8]], expected: 23 },
    ],
  },
  {
    slug: "product-of-array-except-self",
    title: "Product of Array Except Self",
    difficulty: "MEDIUM",
    category: "ARRAYS",
    description:
      "Given an integer array nums, return an array answer such that answer[i] is equal to the product of all the elements of nums except nums[i], without using division.",
    starterCode:
      "function productExceptSelf(nums) {\n  // Return product array\n  \n}",
    testCases: [
      { input: [[1, 2, 3, 4]], expected: [24, 12, 8, 6] },
      { input: [[2, 3, 4, 5]], expected: [60, 40, 30, 24] },
    ],
  },
  {
    slug: "coin-change",
    title: "Coin Change",
    difficulty: "MEDIUM",
    category: "DYNAMIC PROGRAMMING",
    description:
      "Given an integer array coins representing coin denominations and an integer amount, return the fewest number of coins needed to make up that amount, or -1 if impossible.",
    starterCode:
      "function coinChange(coins, amount) {\n  // Return minimum coins or -1\n  \n}",
    testCases: [
      { input: [[1, 2, 5], 11], expected: 3 },
      { input: [[2], 3], expected: -1 },
      { input: [[1], 0], expected: 0 },
    ],
  },
  {
    slug: "trapping-rain-water",
    title: "Trapping Rain Water",
    difficulty: "HARD",
    category: "TWO POINTERS",
    description:
      "Given n non-negative integers representing an elevation map where the width of each bar is 1, compute how much water it can trap after raining.",
    starterCode:
      "function trap(height) {\n  // Return total trapped water units\n  \n}",
    testCases: [
      { input: [[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], expected: 6 },
      { input: [[4, 2, 0, 3, 2, 5]], expected: 9 },
    ],
  },
];

const run = async () => {
  await connectDB();
  const connection = await getConnection();
  try {
    for (const p of PROBLEMS) {
      await connection.execute(
        `MERGE INTO CODING_PROBLEMS c
         USING (SELECT :slug AS SLUG FROM DUAL) src
         ON (c.SLUG = src.SLUG)
         WHEN MATCHED THEN
           UPDATE SET TITLE = :title,
                      DIFFICULTY = :difficulty,
                      CATEGORY = :category,
                      DESCRIPTION = :description,
                      STARTER_CODE = :starterCode,
                      TEST_CASES = :testCases
         WHEN NOT MATCHED THEN
           INSERT (SLUG, TITLE, DIFFICULTY, CATEGORY, DESCRIPTION, STARTER_CODE, TEST_CASES)
           VALUES (:slug, :title, :difficulty, :category, :description, :starterCode, :testCases)`,
        {
          slug: p.slug,
          title: p.title,
          difficulty: p.difficulty,
          category: p.category,
          description: p.description,
          starterCode: p.starterCode,
          testCases: JSON.stringify(p.testCases),
        },
        { autoCommit: true }
      );
      console.log(`Synced problem: [${p.difficulty}] ${p.title}`);
    }
    const res = await connection.execute(
      `SELECT PROBLEM_ID, TITLE, DIFFICULTY FROM CODING_PROBLEMS ORDER BY PROBLEM_ID`
    );
    console.log("Total problems in Oracle DB:", res.rows.length);
  } finally {
    await connection.close();
  }
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Problem seed failed:", err);
    process.exit(1);
  });
